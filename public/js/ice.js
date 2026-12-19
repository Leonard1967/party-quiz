// Connection servers for PeerJS. STUN finds the direct way; the TURN relay (metered.ca, free plan) carries the
// data when no direct connection is possible (VPN, strict routers, blocked UDP).
// The login is made for use in the browser and therefore public. It is not the account's secret key.
const TURN = { username: 'cdd6ff56edf1440714b7f279', credential: 'VPz/va1+jA26FJYy' };
const RELAY = 'global.relay.metered.ca';

export const PEER_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    ...(TURN.username
      ? [{ urls: [`turn:${RELAY}:80`, `turn:${RELAY}:80?transport=tcp`, `turn:${RELAY}:443`, `turns:${RELAY}:443?transport=tcp`], ...TURN }]
      : []),
  ],
};
