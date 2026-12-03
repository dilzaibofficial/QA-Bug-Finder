import { io } from "socket.io-client";

// One shared connection for the whole app.
export const socket = io(process.env.REACT_APP_API_BASE || "http://localhost:5000", {
  autoConnect: true,
  transports: ["websocket", "polling"],
});

// The server says "bug data changed" (AI Bug Fixer finished a file, a status was
// updated, a re-analysis ran …). Pages call this to refetch right away instead of
// waiting for their next poll. Bursts are merged into one refetch. Returns unsubscribe.
export const onBugsChanged = (callback, waitMs = 350) => {
  let timer;
  const handler = () => {
    clearTimeout(timer);
    timer = setTimeout(callback, waitMs);
  };
  socket.on("bugs_changed", handler);
  return () => {
    clearTimeout(timer);
    socket.off("bugs_changed", handler);
  };
};
