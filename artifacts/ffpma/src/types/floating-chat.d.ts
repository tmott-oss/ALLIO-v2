interface FloatingChatChangeEventDetail {
  open: boolean;
}

interface FloatingChatChangeEvent extends CustomEvent<FloatingChatChangeEventDetail> {}

interface WindowEventMap {
  "floating-chat-change": FloatingChatChangeEvent;
}

interface Window {
  __floatingChatOpen?: boolean;
}
