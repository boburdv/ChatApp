import PropTypes from 'prop-types';
import uuid from 'react-native-uuid';
import { Ionicons } from '@expo/vector-icons';
import EmojiModal from 'react-native-emoji-modal';
import React, { useRef, useMemo, useState, useEffect, useCallback } from 'react';
import { Send, Bubble, GiftedChat, InputToolbar } from 'react-native-gifted-chat';
import {
  View,
  Text,
  Alert,
  AppState,
  Keyboard,
  StyleSheet,
  BackHandler,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';

import { auth } from '../config/firebase';
import { colors } from '../config/constants';
import { mergeMessages, MESSAGE_STATUS, normalizeMessage } from '../utils/chat';
import {
  getChatMetadata,
  sendChatMessage,
  ensureChatSchema,
  loadPendingMessages,
  flushPendingMessages,
  removePendingMessage,
  upsertPendingMessage,
  subscribeToChatMessages,
  clearDeliveredPendingMessages,
} from '../services/chatMessageService';

const RenderLoading = () => (
  <View style={styles.loadingContainer}>
    <ActivityIndicator size="large" color={colors.teal} />
  </View>
);

const RenderBubble = (props) => (
  <Bubble
    {...props}
    wrapperStyle={{
      right: { backgroundColor: colors.primary },
      left: { backgroundColor: '#8282823c' },
    }}
  />
);

const RenderInputToolbar = (props, handleEmojiPanel) => (
  <InputToolbar
    {...props}
    renderActions={() => RenderActions(handleEmojiPanel)}
    containerStyle={{
      backgroundColor: '#f3f7fc',
      borderTopWidth: 0,
    }}
    primaryStyle={styles.inputToolbar}
  />
);

const RenderSend = (props) => {
  const { text, onSend } = props;

  return (
    <TouchableOpacity
      style={styles.sendIconContainer}
      onPress={() => {
        if (text && text.trim().length > 0) {
          onSend([{ text: text.trim() }], true);
        }
      }}
    >
      <Ionicons name="send" size={24} color={colors.teal} />
    </TouchableOpacity>
  );
};

const RenderActions = (handleEmojiPanel) => (
  <TouchableOpacity
    accessibilityHint="Open emoji picker"
    accessibilityLabel="Open emojis"
    accessibilityRole="button"
    style={styles.emojiIcon}
    onPress={handleEmojiPanel}
  >
    <View>
      <Ionicons name="happy-outline" size={32} color={colors.teal} />
    </View>
  </TouchableOpacity>
);

const buildOutgoingMessage = (message = {}) =>
  normalizeMessage({
    ...message,
    _id: message._id ?? String(uuid.v4()),
    createdAt: message.createdAt ?? new Date(),
    status: message.status ?? MESSAGE_STATUS.SENDING,
    user: {
      _id: auth?.currentUser?.email,
      name: auth?.currentUser?.displayName,
      avatar: 'https://i.pravatar.cc/300',
      ...message.user,
    },
  });

function Chat({ route }) {
  const [serverMessages, setServerMessages] = useState([]);
  const [pendingMessages, setPendingMessages] = useState([]);
  const [modal, setModal] = useState(false);
  const [loading, setLoading] = useState(true);

  const displayedMessages = useMemo(
    () => mergeMessages(serverMessages, pendingMessages),
    [pendingMessages, serverMessages]
  );

  const failedMessagesCount = pendingMessages.filter(
    (message) => message.status === MESSAGE_STATUS.FAILED
  ).length;

  const sendingMessagesCount = pendingMessages.filter(
    (message) => message.status === MESSAGE_STATUS.SENDING
  ).length;

  const syncPendingMessages = useCallback(async () => {
    const storedPendingMessages = await loadPendingMessages(route.params.id);
    setPendingMessages(storedPendingMessages);
  }, [route.params.id]);

  const sendMessage = useCallback(
    async (message, { showFailureAlert = true } = {}) => {
      const optimisticMessage = buildOutgoingMessage(message);

      setPendingMessages((previousMessages) =>
        mergeMessages(
          [],
          [
            optimisticMessage,
            ...previousMessages.filter(
              (previousMessage) => previousMessage._id !== optimisticMessage._id
            ),
          ]
        )
      );
      await upsertPendingMessage(route.params.id, optimisticMessage);

      try {
        await sendChatMessage({
          chatId: route.params.id,
          message: optimisticMessage,
        });
        await removePendingMessage(route.params.id, optimisticMessage._id);

        setPendingMessages((previousMessages) =>
          previousMessages.map((previousMessage) =>
            previousMessage._id === optimisticMessage._id
              ? { ...previousMessage, status: MESSAGE_STATUS.SENT }
              : previousMessage
          )
        );
      } catch (error) {
        const failedMessage = {
          ...optimisticMessage,
          errorMessage: error.message,
          status: MESSAGE_STATUS.FAILED,
        };

        setPendingMessages((previousMessages) =>
          previousMessages.map((previousMessage) =>
            previousMessage._id === optimisticMessage._id ? failedMessage : previousMessage
          )
        );
        await upsertPendingMessage(route.params.id, failedMessage);

        if (showFailureAlert) {
          Alert.alert(
            'Message not sent',
            'The message is still in the chat. Retry it when you are back online.'
          );
        }
      }
    },
    [route.params.id]
  );

  const retryMessage = useCallback(
    async (message) => {
      const sendingMessage = {
        ...message,
        status: MESSAGE_STATUS.SENDING,
      };

      setPendingMessages((previousMessages) =>
        previousMessages.map((previousMessage) =>
          previousMessage._id === sendingMessage._id ? sendingMessage : previousMessage
        )
      );
      await upsertPendingMessage(route.params.id, sendingMessage);
      await sendMessage(sendingMessage, { showFailureAlert: true });
    },
    [route.params.id, sendMessage]
  );

  useEffect(() => {
    let unsubscribe = () => {};

    const initializeChat = async () => {
      try {
        const chatData = await getChatMetadata(route.params.id);

        if (chatData) {
          await ensureChatSchema({ chatId: route.params.id, chatData });
        }

        await syncPendingMessages();

        unsubscribe = subscribeToChatMessages(
          route.params.id,
          async (messages) => {
            setServerMessages(messages);
            setLoading(false);
          },
          (error) => {
            setLoading(false);
            Alert.alert('Unable to load messages', error.message);
          }
        );

        await flushPendingMessages({ chatId: route.params.id });
      } catch (error) {
        setLoading(false);
        Alert.alert('Unable to open chat', error.message);
      }
    };

    initializeChat();

    return () => unsubscribe();
  }, [route.params.id, syncPendingMessages]);

  useEffect(() => {
    const deliveredMessageIds = serverMessages.map((message) => message._id);

    clearDeliveredPendingMessages(route.params.id, deliveredMessageIds)
      .then((nextPendingMessages) => {
        setPendingMessages(nextPendingMessages);
      })
      .catch((error) => {
        console.log('Unable to reconcile pending messages', error);
      });
  }, [route.params.id, serverMessages]);

  useEffect(() => {
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      Keyboard.dismiss();
      if (modal) {
        setModal(false);
        return true;
      }
      return false;
    });

    const keyboardDidShowListener = Keyboard.addListener('keyboardDidShow', () => {
      if (modal) {
        setModal(false);
      }
    });

    const appStateListener = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        flushPendingMessages({ chatId: route.params.id })
          .then(syncPendingMessages)
          .catch((error) => {
            console.log('Unable to flush pending messages', error);
          });
      }
    });

    return () => {
      backHandler.remove();
      keyboardDidShowListener.remove();
      appStateListener.remove();
    };
  }, [modal, route.params.id, syncPendingMessages]);

  const handleEmojiPanel = useCallback(() => {
    setModal((prevModal) => {
      Keyboard.dismiss();
      return !prevModal;
    });
  }, []);

  const handleMessageLongPress = useCallback(
    (_context, message) => {
      if (message.status !== MESSAGE_STATUS.FAILED) {
        return;
      }

      Alert.alert('Failed message', 'Retry sending this message?', [
        {
          text: 'Retry',
          onPress: () => retryMessage(message),
        },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const nextPendingMessages = pendingMessages.filter(
              (pendingMessage) => pendingMessage._id !== message._id
            );

            setPendingMessages(nextPendingMessages);
            await removePendingMessage(route.params.id, message._id);
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [pendingMessages, retryMessage, route.params.id]
  );

  return (
    <>
      <GiftedChat
        messages={displayedMessages}
        showAvatarForEveryMessage={false}
        showUserAvatar={false}
        onSend={(messagesToSend) => sendMessage(messagesToSend[0])}
        imageStyle={{ height: 212, width: 212 }}
        messagesContainerStyle={{ backgroundColor: '#f3f7fc' }}
        textInputStyle={{ backgroundColor: '#fff' }}
        user={{
          _id: auth?.currentUser?.email,
          name: auth?.currentUser?.displayName,
          avatar: 'https://i.pravatar.cc/300',
        }}
        renderBubble={RenderBubble}
        renderSend={(props) => <RenderSend {...props} />}
        alwaysShowSend
        renderUsernameOnMessage
        renderAvatarOnTop
        renderInputToolbar={(props) => RenderInputToolbar(props, handleEmojiPanel)}
        minInputToolbarHeight={56}
        scrollToBottom
        onPressActionButton={handleEmojiPanel}
        scrollToBottomStyle={styles.scrollToBottomStyle}
        renderLoading={loading ? RenderLoading : undefined}
        renderChatFooter={() => {
          if (failedMessagesCount > 0) {
            return (
              <Text style={styles.statusBanner}>
                {failedMessagesCount} message{failedMessagesCount > 1 ? 's' : ''} failed. Long-press
                to retry or remove.
              </Text>
            );
          }

          if (sendingMessagesCount > 0) {
            return (
              <Text style={styles.statusBanner}>
                Sending {sendingMessagesCount} message{sendingMessagesCount > 1 ? 's' : ''}...
              </Text>
            );
          }

          return null;
        }}
        onLongPress={handleMessageLongPress}
      />

      {modal && (
        <EmojiModal
          onPressOutside={handleEmojiPanel}
          modalStyle={styles.emojiModal}
          containerStyle={styles.emojiContainerModal}
          backgroundStyle={styles.emojiBackgroundModal}
          columns={5}
          emojiSize={66}
          activeShortcutColor={colors.primary}
          onEmojiSelected={(emoji) => {
            sendMessage({
              _id: String(uuid.v4()),
              createdAt: new Date(),
              text: emoji,
            });
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  addImageIcon: {
    alignItems: 'center',
    borderRadius: 22,
    bottom: 2,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  emojiBackgroundModal: {},
  emojiContainerModal: {
    height: 395,
    width: 396,
  },
  emojiIcon: {
    alignItems: 'center',
    borderRadius: 22,
    bottom: 2,
    height: 44,
    justifyContent: 'center',
    marginLeft: 4,
    width: 44,
  },
  emojiModal: {},
  inputToolbar: {
    alignItems: 'center',
    backgroundColor: 'white',
    borderColor: colors.grey,
    borderRadius: 25,
    borderWidth: 0.5,
    flexDirection: 'row',
    marginHorizontal: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 10,
  },
  loadingContainer: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  loadingContainerUpload: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 999,
  },
  scrollToBottomStyle: {
    backgroundColor: colors.primary,
  },
  sendIconContainer: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    marginHorizontal: 8,
    width: 44,
  },
  statusBanner: {
    color: '#475569',
    fontSize: 13,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
});

Chat.propTypes = {
  route: PropTypes.shape({
    params: PropTypes.shape({
      id: PropTypes.string.isRequired,
    }).isRequired,
  }).isRequired,
};

export default Chat;
