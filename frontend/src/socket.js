import { io } from 'socket.io-client';
import { BACKEND_URL } from './api';

// One authenticated Socket.IO connection per session (JWT checked at handshake)
let socket = null;

export function getSocket() {
  const token = localStorage.getItem('tm_token');
  if (!token) return null;
  if (!socket) {
    socket = io(BACKEND_URL, { auth: { token }, transports: ['websocket', 'polling'] });
  }
  return socket;
}

export function closeSocket() {
  if (socket) socket.disconnect();
  socket = null;
}

/** Subscribe to events for the lifetime of a component. Returns the unsubscribe function. */
export function subscribe(handlers) {
  const s = getSocket();
  if (!s) return () => {};
  Object.entries(handlers).forEach(([event, fn]) => s.on(event, fn));
  return () => Object.entries(handlers).forEach(([event, fn]) => s.off(event, fn));
}
