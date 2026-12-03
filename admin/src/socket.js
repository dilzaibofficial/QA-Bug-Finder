import { io } from "socket.io-client";

// One shared connection for the whole admin panel. Same VITE_API_BASE as
// api.js so both point at the same backend, local or deployed.
export const socket = io(import.meta.env.VITE_API_BASE || "http://localhost:5000", {
  autoConnect: true,
  transports: ["websocket", "polling"],
});
