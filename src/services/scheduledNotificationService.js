const mongoose = require('mongoose');
const { getRegistryConnection, getTenantConnection } = require('../config/registryDb');
const tenantSchema = require('../models/tenantSchema');
const { createAndBroadcast } = require('../controllers/notificationController');
const { publicUrl } = require('../utils/apiResponse');
const Suvichar = require('../models/suvicharModel');
const { tenantContext } = require('../utils/tenantContext');

let schedulerInterval = null;
let isRunning = false;

const runInTenant = (conn, fn) => {
  if (conn && conn !== mongoose.connection) {
    return tenantContext.run({ tenantConn: conn }, fn);
  }
  return fn();
};

/**
 * Checks all active database connections (default + tenants)
 * for events and news whose date/start_time has arrived and sends reminder notifications.
 */
const checkAndSendScheduledNotifications = async () => {
  if (isRunning) return;
  isRunning = true;

  try {
    const now = new Date();
    // Look for events/news scheduled on or before now (within a 24h grace window)
    const gracePastWindow = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // 1. Gather all connections to check: default mongoose connection + all active tenant DBs
    const connectionsToCheck = [{ conn: mongoose.connection, name: 'default' }];

    try {
      const registryConn = await getRegistryConnection();
      const Tenant = registryConn.models.Tenant || registryConn.model('Tenant', tenantSchema);
      const activeTenants = await Tenant.find({ status: { $ne: 0 } }).lean();

      for (const tenant of activeTenants) {
        if (tenant.slug) {
          const dbName = tenant.slug.startsWith('parivar_') ? tenant.slug : `parivar_${tenant.slug}`;
          const tConn = await getTenantConnection(dbName);
          if (tConn && tConn.readyState === 1) {
            connectionsToCheck.push({ conn: tConn, name: dbName });
          }
        }
      }
    } catch (err) {
      console.warn('[Scheduler Registry Warning]:', err.message);
    }

    // 2. Iterate through each database connection and process due reminders
    for (const { conn, name } of connectionsToCheck) {
      if (!conn || conn.readyState !== 1) continue;

      const Event = conn.models.Event;
      const News = conn.models.News;
      const tenantConnForCtx = conn === mongoose.connection ? null : conn;

      // Process Events
      if (Event) {
        try {
          const dueEvents = await Event.find({
            status: 1,
            send_notification: { $ne: false },
            reminder_sent: { $ne: true },
            start_time: { $exists: true, $ne: null, $lte: now, $gte: gracePastWindow }
          }).lean();

          for (const ev of dueEvents) {
            // Atomically claim this event so concurrent processes cannot double-send
            const claimedEvent = await Event.findOneAndUpdate(
              { _id: ev._id, reminder_sent: { $ne: true } },
              { $set: { reminder_sent: true } },
              { new: true }
            ).lean();
            if (!claimedEvent) continue;

            console.log(`[Scheduler] ⏰ Auto-sending event reminder for "${ev.title}" in DB [${name}]`);

            const fakeReq = {
              protocol: 'http',
              get: (header) => (header === 'host' ? 'localhost:5000' : ''),
              tenantConn: conn
            };

            const imageUrl = ev.image ? publicUrl(fakeReq, ev.image) : '';
            const eventDate = ev.start_time || ev.event_date || ev.createdAt || '';

            await runInTenant(conn, () =>
              createAndBroadcast({
                title: `Event Reminder: ${ev.title}`,
                body: ev.description?.slice(0, 150) || `Today is ${ev.title}! Don't forget to join.`,
                image: imageUrl,
                type: 'event',
                ref_id: String(ev._id || ev.id),
                date: eventDate,
                event_location: ev.event_location || '',
                target_type: ev.target_type || 'all',
                target_users: ev.target_users || [],
                tenantConn: tenantConnForCtx
              })
            );
          }
        } catch (eventErr) {
          console.error(`[Scheduler Event Error in ${name}]:`, eventErr.message);
        }
      }

      // Process News
      if (News) {
        try {
          const dueNews = await News.find({
            status: 1,
            send_notification: { $ne: false },
            reminder_sent: { $ne: true },
            date: { $exists: true, $ne: null, $lte: now, $gte: gracePastWindow }
          }).lean();

          for (const nw of dueNews) {
            // Atomically claim this news item
            const claimedNews = await News.findOneAndUpdate(
              { _id: nw._id, reminder_sent: { $ne: true } },
              { $set: { reminder_sent: true } },
              { new: true }
            ).lean();
            if (!claimedNews) continue;

            console.log(`[Scheduler] 📰 Auto-sending news reminder for "${nw.title}" in DB [${name}]`);

            const fakeReq = {
              protocol: 'http',
              get: (header) => (header === 'host' ? 'localhost:5000' : ''),
              tenantConn: conn
            };

            const imageUrl = nw.image ? publicUrl(fakeReq, nw.image) : '';
            const newsDate = nw.date || nw.cdate || nw.createdAt || '';

            await runInTenant(conn, () =>
              createAndBroadcast({
                title: nw.title,
                body: nw.description?.slice(0, 150) || nw.content?.slice(0, 150) || '',
                image: imageUrl,
                type: 'news',
                ref_id: String(nw._id || nw.id),
                date: newsDate,
                target_type: nw.target_type || 'all',
                target_users: nw.target_users || [],
                tenantConn: tenantConnForCtx
              })
            );
          }
        } catch (newsErr) {
          console.error(`[Scheduler News Error in ${name}]:`, newsErr.message);
        }
      }

      // Process Suvichar (Daily Thought Notification to ALL members on current date)
      const SuvicharModel = conn.models.Suvichar || Suvichar;
      if (SuvicharModel) {
        try {
          const kolkataParts = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
          }).formatToParts(now);
          const kMap = {};
          kolkataParts.forEach(p => { kMap[p.type] = p.value; });
          const todayDateStr = `${kMap.year}-${kMap.month}-${kMap.day}`;

          const endOfToday = new Date(`${todayDateStr}T23:59:59.999Z`);

          const dueSuvichars = await SuvicharModel.find({
            status: 1,
            send_notification: { $ne: false },
            notification_sent: { $ne: true },
            reminder_sent: { $ne: true },
            date: { $exists: true, $ne: null, $lte: endOfToday, $gte: gracePastWindow }
          }).lean();

          for (const suv of dueSuvichars) {
            const claimedSuvichar = await SuvicharModel.findOneAndUpdate(
              { _id: suv._id, notification_sent: { $ne: true }, reminder_sent: { $ne: true } },
              { $set: { notification_sent: true, reminder_sent: true, notified_date: todayDateStr } },
              { new: true }
            ).lean();
            if (!claimedSuvichar) continue;

            console.log(`[Scheduler] ✨ Auto-sending Daily Suvichar notification for "${suv.title || 'આજનો સુવિચાર'}" in DB [${name}] to ALL members`);

            const fakeReq = {
              protocol: 'http',
              get: (header) => (header === 'host' ? 'localhost:5000' : ''),
              tenantConn: conn
            };

            const imageUrl = suv.image ? publicUrl(fakeReq, suv.image) : '';
            const thoughtText = suv.suvichar || suv.description || '';
            const authorText = suv.author ? ` - ${suv.author}` : '';
            const varVal = suv.var || suv.vaar || '';
            const vaarText = varVal ? ` (${varVal})` : '';

            await runInTenant(conn, () =>
              createAndBroadcast({
                title: `✨ આજનો સુવિચાર${vaarText}`,
                body: `${thoughtText}${authorText}`.slice(0, 200),
                image: imageUrl,
                type: 'suvichar',
                ref_id: String(suv._id || suv.id),
                date: suv.date || now,
                target_type: 'all',
                target_users: [],
                tenantConn: tenantConnForCtx
              })
            );
          }
        } catch (suvErr) {
          console.error(`[Scheduler Suvichar Error in ${name}]:`, suvErr.message);
        }
      }

      // Process Birthdays & Anniversaries
      const User = conn.models.User;
      if (User) {
        const currentMonth = now.getMonth() + 1; // 1-12
        const currentDay = now.getDate(); // 1-31
        const currentYear = now.getFullYear();

        // End of today (23:59:59.999) for auto-expiring birthday/anniversary greeting
        const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

        // 1. Process Today's Birthdays
        try {
          const birthdayUsers = await User.find({
            status: { $ne: 0 },
            dob: { $exists: true, $ne: null },
            $or: [
              { birthday_notification_year: { $ne: currentYear } },
              { birthday_notification_year: { $exists: false } },
              { birthday_notification_year: null }
            ],
            $expr: {
              $and: [
                { $eq: [{ $type: "$dob" }, "date"] },
                { $eq: [{ $month: "$dob" }, currentMonth] },
                { $eq: [{ $dayOfMonth: "$dob" }, currentDay] }
              ]
            }
          }).lean();

          for (const bUser of birthdayUsers) {
            const claimedBUser = await User.findOneAndUpdate(
              {
                _id: bUser._id,
                $or: [
                  { birthday_notification_year: { $ne: currentYear } },
                  { birthday_notification_year: { $exists: false } },
                  { birthday_notification_year: null }
                ]
              },
              { $set: { birthday_notification_year: currentYear } },
              { new: true }
            ).lean();
            if (!claimedBUser) continue;

            const memberName = [bUser.first_name, bUser.middle_name, bUser.last_name].filter(Boolean).join(' ') || 'Member';
            console.log(`[Scheduler] 🎂 Auto-sending Birthday Wish specifically to "${memberName}" in DB [${name}]`);

            const fakeReq = {
              protocol: 'http',
              get: (header) => (header === 'host' ? 'localhost:5000' : ''),
              tenantConn: conn
            };
            const userImage = bUser.image || bUser.profile_image ? publicUrl(fakeReq, bUser.image || bUser.profile_image) : '';

            await runInTenant(conn, () =>
              createAndBroadcast({
                title: `🎂 Happy Birthday ${memberName}!`,
                body: `Wishing you a very Happy Birthday filled with joy, peace, and prosperity! 🎉`,
                image: userImage,
                type: 'birthday',
                ref_id: String(bUser._id || bUser.id),
                target_type: 'specific', // Send specifically to the user whose birthday it is
                target_users: [bUser._id],
                expires_at: endOfToday, // Disappears automatically when the day ends
                tenantConn: tenantConnForCtx
              })
            );
          }
        } catch (bErr) {
          console.error(`[Scheduler Birthday Error in ${name}]:`, bErr.message);
        }

        // 2. Process Today's Anniversaries
        try {
          const anniversaryUsers = await User.find({
            status: { $ne: 0 },
            anniversary: { $exists: true, $ne: null },
            $or: [
              { anniversary_notification_year: { $ne: currentYear } },
              { anniversary_notification_year: { $exists: false } },
              { anniversary_notification_year: null }
            ],
            $expr: {
              $and: [
                { $eq: [{ $type: "$anniversary" }, "date"] },
                { $eq: [{ $month: "$anniversary" }, currentMonth] },
                { $eq: [{ $dayOfMonth: "$anniversary" }, currentDay] }
              ]
            }
          }).lean();

          for (const aUser of anniversaryUsers) {
            const claimedAUser = await User.findOneAndUpdate(
              {
                _id: aUser._id,
                $or: [
                  { anniversary_notification_year: { $ne: currentYear } },
                  { anniversary_notification_year: { $exists: false } },
                  { anniversary_notification_year: null }
                ]
              },
              { $set: { anniversary_notification_year: currentYear } },
              { new: true }
            ).lean();
            if (!claimedAUser) continue;

            const memberName = [aUser.first_name, aUser.middle_name, aUser.last_name].filter(Boolean).join(' ') || 'Member';
            console.log(`[Scheduler] 💐 Auto-sending Anniversary Wish specifically to "${memberName}" in DB [${name}]`);

            const fakeReq = {
              protocol: 'http',
              get: (header) => (header === 'host' ? 'localhost:5000' : ''),
              tenantConn: conn
            };
            const userImage = aUser.image || aUser.profile_image ? publicUrl(fakeReq, aUser.image || aUser.profile_image) : '';

            await runInTenant(conn, () =>
              createAndBroadcast({
                title: `💐 Happy Wedding Anniversary ${memberName}!`,
                body: `Warmest congratulations on your Wedding Anniversary! Wishing you endless love, happiness & togetherness. 🎊`,
                image: userImage,
                type: 'anniversary',
                ref_id: String(aUser._id || aUser.id),
                target_type: 'specific', // Send specifically to the user whose anniversary it is
                target_users: [aUser._id],
                expires_at: endOfToday, // Disappears automatically when the day ends
                tenantConn: tenantConnForCtx
              })
            );
          }
        } catch (aErr) {
          console.error(`[Scheduler Anniversary Error in ${name}]:`, aErr.message);
        }
      }
    }
  } catch (globalErr) {
    console.error('[ScheduledNotificationService Global Error]:', globalErr.message);
  } finally {
    isRunning = false;
  }
};



/**
 * Starts the recurring scheduler interval (e.g. checks every 1 minute)
 */
const startScheduler = (intervalMs = 60 * 1000) => {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
  }

  // Run initial check after 5 seconds of boot
  setTimeout(() => {
    checkAndSendScheduledNotifications();
  }, 5000);

  // Setup periodic interval
  schedulerInterval = setInterval(() => {
    checkAndSendScheduledNotifications();
  }, intervalMs);

  console.log(`[Scheduler] 🚀 Automated Scheduled Notification Service active (Interval: ${intervalMs / 1000}s)`);
};

const stopScheduler = () => {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
};

module.exports = {
  startScheduler,
  stopScheduler,
  checkAndSendScheduledNotifications
};
