const jwt = require('jsonwebtoken');
const ConversationMember = require('../models/ConversationMember');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const User = require('../models/userModels');
const CommitteeMember = require('../models/committeeMemberModel');
const mongoose = require('mongoose');
const { getLinkedUserIds } = require('../utils/chatHelper');

let _io = null;

// Track online users in memory: userId -> Set of socketIds
const onlineUsers = new Map();

module.exports = {
  init: (httpServer) => {
    const { Server } = require('socket.io');
    _io = new Server(httpServer, {
      cors: { 
        origin: '*', 
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        credentials: true
      }
    });

    // Middleware for Socket Auth
    _io.use((socket, next) => {
      const rawToken = socket.handshake.auth?.token || socket.handshake.headers?.token || socket.handshake.query?.token;
      if (!rawToken) {
        return next(new Error('Authentication error: No token provided'));
      }

      const token = String(rawToken).replace(/^Bearer\s+/i, '').trim();

      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'supersecretfamilykey');
        socket.user = decoded;
        return next();
      } catch (err) {
        // Fallback for alternate secret
        try {
          const decoded2 = jwt.verify(token, 'ParivarApp2024$');
          socket.user = decoded2;
          return next();
        } catch (e) {
          console.error('Socket JWT Auth Error:', err.message);
          return next(new Error('Authentication error: ' + err.message));
        }
      }
    });

    _io.on('connection', async (socket) => {
      const userId = String(socket.user.id || socket.user._id || socket.user.userId || '');
      if (!userId) {
        socket.disconnect();
        return;
      }

      // Resolve all linked IDs (CommitteeMember <-> User) for this person
      let linkedIds = [userId];
      try {
        const { allIds } = await getLinkedUserIds(userId);
        if (allIds && allIds.length > 0) {
          linkedIds = allIds.map(String);
        }
      } catch (_) {}

      // Add to online users for all linked IDs
      linkedIds.forEach(id => {
        if (!onlineUsers.has(id)) {
          onlineUsers.set(id, new Set());
        }
        onlineUsers.get(id).add(socket.id);
        socket.broadcast.emit('user_online', { userId: id });
        socket.join(`user_${id}`);
      });

      socket.join('broadcast');

      // Allow client to query current online users list
      socket.on('get_online_users', (callback) => {
        if (typeof callback === 'function') {
          callback(Array.from(onlineUsers.keys()));
        }
      });

      // === CHAT EVENTS ===

      // Join Conversation Room
      socket.on('join_conversation', async (conversationId) => {
        try {
          if (!conversationId) return;
          socket.join(`conv_${conversationId}`);
        } catch (err) {
          console.error('Error joining conversation', err);
        }
      });

      // Leave Conversation Room
      socket.on('leave_conversation', (conversationId) => {
        if (conversationId) {
          socket.leave(`conv_${conversationId}`);
        }
      });

      // Send Message
      socket.on('send_message', async (data, callback) => {
        try {
          const { conversationId, message = '', messageType = 'text', attachments = [] } = data || {};
          const replyToId = data?.replyTo || data?.replyToMessageId || data?.reply_to || data?.reply_to_message_id;

          const hasText = Boolean(message && String(message).trim());
          const hasAttachments = Array.isArray(attachments) && attachments.length > 0;

          if ((!hasText && !hasAttachments) || !conversationId) {
            if (typeof callback === 'function') {
              callback({ success: false, error: 'Message content or attachment, and conversationId are required' });
            }
            return;
          }

          const userObj = mongoose.isValidObjectId(userId) ? new mongoose.Types.ObjectId(userId) : userId;

          let validReplyTo = null;
          if (replyToId && mongoose.isValidObjectId(replyToId)) {
            const origMsg = await Message.findOne({ _id: replyToId, conversationId }).lean();
            if (origMsg) {
              validReplyTo = origMsg._id;
            }
          }

          // Save message to database
          const newMessage = await Message.create({
            conversationId,
            senderId: userObj,
            message: hasText ? String(message).trim() : '',
            messageType: messageType || (hasAttachments ? 'image' : 'text'),
            attachments: hasAttachments ? attachments : [],
            replyTo: validReplyTo,
            deliveredTo: [],
            readBy: [{ userId: userObj, readAt: new Date() }]
          });

          // Update conversation timestamp and lastMessage
          await Conversation.findByIdAndUpdate(conversationId, {
            lastMessage: newMessage._id,
            lastMessageAt: new Date()
          });

          // Populate sender info
          let populatedMessage = await Message.findById(newMessage._id)
            .populate('senderId', 'first_name last_name image profile_image number')
            .populate({
              path: 'replyTo',
              select: '_id message messageType attachments senderId createdAt isDeleted',
              populate: {
                path: 'senderId',
                select: 'first_name last_name number image profile_image'
              }
            })
            .lean();

          if (!populatedMessage.senderId) {
            const cm = await CommitteeMember.findById(userId).select('first_name last_name image profile_image number designation').lean();
            if (cm) {
              populatedMessage.senderId = cm;
            } else {
              populatedMessage.senderId = { _id: userId, first_name: 'Member', last_name: '' };
            }
          }

          if (populatedMessage.replyTo && populatedMessage.replyTo.senderId && !populatedMessage.replyTo.senderId.first_name) {
            const rId = String(populatedMessage.replyTo.senderId._id || populatedMessage.replyTo.senderId);
            const rcm = await CommitteeMember.findById(rId).select('first_name last_name image profile_image number designation').lean();
            if (rcm) populatedMessage.replyTo.senderId = rcm;
          }

          if (data?.clientTempId) {
            populatedMessage.clientTempId = data.clientTempId;
          }

          // Determine initial delivered status based on whether recipient is currently online
          const members = await ConversationMember.find({ conversationId, isActive: true }).select('userId').lean();
          const recipientIds = members.map(m => String(m.userId)).filter(id => !linkedIds.includes(id));
          
          let anyRecipientOnline = false;
          recipientIds.forEach(mId => {
            if (onlineUsers.has(mId) && onlineUsers.get(mId)?.size > 0) {
              anyRecipientOnline = true;
            }
          });

          if (anyRecipientOnline) {
            const deliveredEntries = recipientIds
              .filter(mId => onlineUsers.has(mId) && onlineUsers.get(mId)?.size > 0)
              .map(mId => ({ userId: mongoose.isValidObjectId(mId) ? new mongoose.Types.ObjectId(mId) : mId, deliveredAt: new Date() }));
            
            if (deliveredEntries.length > 0) {
              await Message.findByIdAndUpdate(newMessage._id, {
                $addToSet: { deliveredTo: { $each: deliveredEntries } }
              });
              populatedMessage.deliveredTo = deliveredEntries;
            }
          }

          // If the sender has other tabs/windows open, notify their other sockets across all linked IDs
          linkedIds.forEach(id => {
            socket.broadcast.to(`user_${id}`).emit('receive_message', populatedMessage);
          });

          // Notify each recipient member once (to their personal room user_mId)
          recipientIds.forEach(mId => {
            _io.to(`user_${mId}`).emit('receive_message', populatedMessage);
            _io.to(`user_${mId}`).emit('conversation_updated', {
              conversationId,
              lastMessage: populatedMessage,
              lastMessageAt: populatedMessage.createdAt,
              senderId: userId
            });
            _io.to(`user_${mId}`).emit('unread_count_updated', {
              conversationId,
              senderId: userId
            });
          });
          
          if (typeof callback === 'function') {
            callback({ success: true, message: populatedMessage });
          }
        } catch (err) {
          console.error('Error sending message:', err);
          if (typeof callback === 'function') {
            callback({ success: false, error: err.message });
          }
        }
      });

      // Confirm message delivery from recipient client
      socket.on('message_delivered', async ({ messageId, conversationId } = {}) => {
        try {
          if (!messageId) return;
          const userObj = mongoose.isValidObjectId(userId) ? new mongoose.Types.ObjectId(userId) : userId;
          const updatedMsg = await Message.findByIdAndUpdate(
            messageId,
            { $addToSet: { deliveredTo: { userId: userObj, deliveredAt: new Date() } } },
            { new: true }
          );
          if (updatedMsg) {
            _io.to(`conv_${conversationId}`).emit('message_status_updated', {
              messageId,
              conversationId,
              deliveredTo: updatedMsg.deliveredTo,
              readBy: updatedMsg.readBy
            });
            if (updatedMsg.senderId) {
              _io.to(`user_${String(updatedMsg.senderId)}`).emit('message_status_updated', {
                messageId,
                conversationId,
                deliveredTo: updatedMsg.deliveredTo,
                readBy: updatedMsg.readBy
              });
            }
          }
        } catch (err) {
          console.error('Error recording message delivery:', err);
        }
      });

      // Typing indicators
      socket.on('typing_start', ({ conversationId } = {}) => {
        if (conversationId) {
          socket.to(`conv_${conversationId}`).emit('typing_start', { conversationId, userId });
        }
      });

      socket.on('typing_stop', ({ conversationId } = {}) => {
        if (conversationId) {
          socket.to(`conv_${conversationId}`).emit('typing_stop', { conversationId, userId });
        }
      });

      // Message Read / Seen
      socket.on('mark_read', async ({ conversationId } = {}) => {
        try {
          if (!conversationId) return;
          const userObj = mongoose.isValidObjectId(userId) ? new mongoose.Types.ObjectId(userId) : userId;
          const userMatches = linkedIds.map(id => mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : id);

          await ConversationMember.updateMany(
            { conversationId, userId: { $in: userMatches } },
            { lastReadAt: new Date() }
          );
          await Message.updateMany(
            { conversationId, 'readBy.userId': { $nin: userMatches } },
            { 
              $push: { readBy: { userId: userObj, readAt: new Date() } },
              $addToSet: { deliveredTo: { userId: userObj, deliveredAt: new Date() } }
            }
          );
          _io.to(`conv_${conversationId}`).emit('messages_read', { conversationId, userId, readByUserId: userId });
          
          // Also notify individual members in case they aren't actively in room
          const convMembers = await ConversationMember.find({ conversationId, isActive: true }).select('userId').lean();
          convMembers.forEach(m => {
            _io.to(`user_${String(m.userId)}`).emit('messages_read', { conversationId, userId, readByUserId: userId });
          });

          linkedIds.forEach(id => {
            _io.to(`user_${id}`).emit('unread_count_updated', { conversationId });
          });
        } catch (err) {
          console.error('Error marking messages as read:', err);
        }
      });

      // Delete message socket event
      socket.on('delete_message', async ({ messageId, conversationId, deleteForEveryone, type } = {}, callback) => {
        try {
          if (!messageId) {
            if (typeof callback === 'function') callback({ success: false, error: 'Message ID is required' });
            return;
          }
          const isForEveryone = Boolean(
            deleteForEveryone === true || 
            deleteForEveryone === 'true' || 
            type === 'for_everyone'
          );

          const message = await Message.findById(messageId);
          if (!message) {
            if (typeof callback === 'function') callback({ success: false, error: 'Message not found' });
            return;
          }

          const convId = conversationId || message.conversationId;
          const userMatches = linkedIds.map(id => mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : id);

          if (isForEveryone) {
            if (!linkedIds.includes(String(message.senderId))) {
              if (typeof callback === 'function') callback({ success: false, error: 'You can only delete your own messages for everyone' });
              return;
            }
            message.isDeleted = true;
            message.deletedForEveryone = true;
            message.deletedAt = new Date();
            message.message = '';
            message.attachments = [];
            await message.save();

            const previousMessage = await Message.findOne({
              conversationId: convId,
              _id: { $ne: message._id },
              isDeleted: { $ne: true }
            }).sort({ createdAt: -1 });

            await Conversation.findByIdAndUpdate(convId, {
              lastMessage: previousMessage ? previousMessage._id : null,
              lastMessageAt: previousMessage ? previousMessage.createdAt : null
            });

            _io.to(`conv_${convId}`).emit('message_deleted', {
              messageId: String(message._id),
              conversationId: String(convId),
              deleteForEveryone: true,
              deletedBy: userId
            });

            const members = await ConversationMember.find({ conversationId: convId, isActive: true }).select('userId').lean();
            members.forEach(m => {
              _io.to(`user_${String(m.userId)}`).emit('message_deleted', {
                messageId: String(message._id),
                conversationId: String(convId),
                deleteForEveryone: true,
                deletedBy: userId
              });
              if (previousMessage) {
                _io.to(`user_${String(m.userId)}`).emit('conversation_updated', {
                  conversationId: String(convId),
                  lastMessage: previousMessage,
                  lastMessageAt: previousMessage.createdAt
                });
              }
            });
          } else {
            await Message.findByIdAndUpdate(message._id, {
              $addToSet: { deletedFor: { $each: userMatches } }
            });

            linkedIds.forEach(id => {
              _io.to(`user_${id}`).emit('message_deleted', {
                messageId: String(message._id),
                conversationId: String(convId),
                deleteForEveryone: false,
                deletedBy: userId
              });
            });
          }

          if (typeof callback === 'function') {
            callback({ success: true, messageId: String(message._id) });
          }
        } catch (err) {
          console.error('Error handling delete_message event:', err);
          if (typeof callback === 'function') callback({ success: false, error: err.message });
        }
      });

      // Disconnect
      socket.on('disconnect', () => {
        linkedIds.forEach(id => {
          const userSockets = onlineUsers.get(id);
          if (userSockets) {
            userSockets.delete(socket.id);
            if (userSockets.size === 0) {
              onlineUsers.delete(id);
              _io.emit('user_offline', { userId: id });
            }
          }
        });
      });
    });

    return _io;
  },

  getIO: () => {
    if (!_io) throw new Error('Socket.io not initialized');
    return _io;
  }
};
