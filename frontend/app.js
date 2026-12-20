/**
 * Secret Santa — Full-Stack Serverless Frontend Application
 * Connected to AWS API Gateway + Python Lambda + DynamoDB + Amazon Cognito
 * Features: Cognito Email OTP Auth, Forgot Password Recovery, Profile Editing,
 *           Password Visibility Toggle, Idempotent Room Join, Mandatory Address,
 *           Auto-Restore Room on Login, Unique 10-Box Wishlists, Exclusions,
 *           Server-Side Draw, Match Reveal, Anonymous Post-Draw Chat,
 *           and Interactive Santa & Reindeer Sleigh Animation Controller.
 */

'use strict';

/* ==========================================================================
   1. DataService (Live AWS Serverless API Layer)
   ========================================================================== */
const STORAGE_KEYS = {
  SESSION: 'ss_session_v1',
  WISHLISTS: 'ss_wishlists_v1',
  ACTIVE_ROOM: 'ss_active_room_v1',
  ACTIVE_PARTICIPANT: 'ss_active_participant_v1',
  USER_ROOMS: 'ss_user_rooms_v1'
};

const API_BASE_URL = 'https://8d0npfgnka.execute-api.ap-southeast-2.amazonaws.com';

const CURRENCY_SYMBOLS = {
  USD: '$',
  INR: '₹',
  EUR: '€',
  GBP: '£'
};

const DataService = {
  _read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },

  _write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },

  /* --- Authentication (Amazon Cognito + Email OTP + Password Recovery + Profile) --- */
  async registerUser({ fullName, email, password }) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          password
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not create account.' };
      }

      if (data.requires_verification) {
        return {
          ok: true,
          requiresVerification: true,
          email: email.trim().toLowerCase(),
          message: data.message
        };
      }

      const user = {
        id: data.user.user_id,
        fullName: data.user.full_name,
        email: data.user.email,
        accessToken: data.access_token || ''
      };
      this.setSession(user);
      return { ok: true, user };
    } catch (err) {
      console.error('Register error:', err);
      return { ok: false, error: 'Network error while creating account.' };
    }
  },

  async verifyOtp({ email, otp }) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otp.trim()
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Invalid or expired OTP code.' };
      }
      return { ok: true, message: data.message };
    } catch (err) {
      console.error('Verify OTP error:', err);
      return { ok: false, error: 'Network error while verifying OTP.' };
    }
  },

  async resendOtp(email) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/resend-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not resend OTP.' };
      }
      return { ok: true, message: data.message };
    } catch (err) {
      console.error('Resend OTP error:', err);
      return { ok: false, error: 'Network error while resending OTP.' };
    }
  },

  async forgotPassword(email) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not send reset code.' };
      }
      return { ok: true, message: data.message };
    } catch (err) {
      console.error('Forgot password error:', err);
      return { ok: false, error: 'Network error while requesting password reset.' };
    }
  },

  async confirmForgotPassword({ email, otp, newPassword }) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/confirm-forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otp.trim(),
          new_password: newPassword
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not reset password.' };
      }
      return { ok: true, message: data.message };
    } catch (err) {
      console.error('Confirm forgot password error:', err);
      return { ok: false, error: 'Network error while resetting password.' };
    }
  },

  async loginUser({ email, password }) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return {
          ok: false,
          requiresVerification: Boolean(data.requires_verification),
          email: email.trim().toLowerCase(),
          error: data.message || 'Invalid email or password.'
        };
      }

      const user = {
        id: data.user.user_id,
        fullName: data.user.full_name,
        email: data.user.email,
        accessToken: data.access_token || ''
      };
      this.setSession(user);
      this.restoreUserRoom(user.id);
      return { ok: true, user };
    } catch (err) {
      console.error('Login error:', err);
      return { ok: false, error: 'Network error while signing in.' };
    }
  },

  async updateProfile({ fullName, city, address }) {
    const session = this.getSession();
    if (!session) return { ok: false, error: 'Please sign in first.' };

    const roomCode = this.getActiveRoomId();
    const participantId = this.getActiveParticipantId();

    try {
      const response = await fetch(`${API_BASE_URL}/auth/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          access_token: session.accessToken || '',
          full_name: fullName.trim(),
          room_code: roomCode || '',
          participant_id: participantId || '',
          city: (city || '').trim(),
          address: (address || '').trim()
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not update profile.' };
      }

      this.setSession({ ...session, fullName: fullName.trim() });
      return { ok: true, message: data.message };
    } catch (err) {
      console.error('Update profile error:', err);
      return { ok: false, error: 'Network error while updating profile.' };
    }
  },

  setSession(user) {
    const safeSession = {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      accessToken: user.accessToken || ''
    };
    this._write(STORAGE_KEYS.SESSION, safeSession);
  },

  getSession() {
    return this._read(STORAGE_KEYS.SESSION, null);
  },

  logout() {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_ROOM);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_PARTICIPANT);
  },

  rememberUserRoom(userId, roomCode, participantId) {
    if (!userId || !roomCode) return;
    const map = this._read(STORAGE_KEYS.USER_ROOMS, {});
    map[userId] = { roomCode, participantId: participantId || '' };
    this._write(STORAGE_KEYS.USER_ROOMS, map);
  },

  restoreUserRoom(userId) {
    if (!userId) return;
    const map = this._read(STORAGE_KEYS.USER_ROOMS, {});
    const saved = map[userId];
    if (saved && saved.roomCode) {
      this.setActiveRoomId(saved.roomCode);
      if (saved.participantId) {
        this.setActiveParticipantId(saved.participantId);
      }
    }
  },

  /* --- Wishlists (10 unique slots, synced to DynamoDB when inside a room) --- */
  _getWishlistKey() {
    const user = this.getSession();
    return user ? user.id : 'guest';
  },

  getWishlistByOwner(ownerId) {
    const all = this._read(STORAGE_KEYS.WISHLISTS, {});
    if (!all[ownerId]) {
      return { items: Array(10).fill(null), completed: false };
    }
    return all[ownerId];
  },

  getCurrentWishlist() {
    return this.getWishlistByOwner(this._getWishlistKey());
  },

  _saveLocalWishlist(ownerId, wishlist) {
    const all = this._read(STORAGE_KEYS.WISHLISTS, {});
    all[ownerId] = wishlist;
    this._write(STORAGE_KEYS.WISHLISTS, all);
  },

  hasDuplicateWish(name, excludeSlotIndex = -1) {
    const normalized = name.trim().toLowerCase();
    const current = this.getCurrentWishlist();
    return current.items.some(
      (item, idx) => idx !== excludeSlotIndex && item && item.name.trim().toLowerCase() === normalized
    );
  },

  saveWishlistSlot(slotIndex, itemData) {
    const ownerId = this._getWishlistKey();
    const current = this.getWishlistByOwner(ownerId);
    current.items[slotIndex] = itemData;
    const filledCount = current.items.filter(Boolean).length;
    if (filledCount < 4) {
      current.completed = false;
    }
    this._saveLocalWishlist(ownerId, current);
    return current;
  },

  markWishlistComplete() {
    const ownerId = this._getWishlistKey();
    const current = this.getWishlistByOwner(ownerId);
    const filledCount = current.items.filter(Boolean).length;
    if (filledCount < 4) {
      return {
        ok: false,
        error: `Please fill at least 4 gift boxes before completing your wishlist (${filledCount}/4 filled).`
      };
    }
    current.completed = true;
    this._saveLocalWishlist(ownerId, current);
    return { ok: true, wishlist: current };
  },

  async syncWishlistToBackend(wishlist) {
    const roomCode = this.getActiveRoomId();
    const participantId = this.getActiveParticipantId();
    if (!roomCode || !participantId) return { ok: true, skipped: true };

    try {
      const response = await fetch(
        `${API_BASE_URL}/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(participantId)}/wishlist`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: wishlist.items,
            completed: Boolean(wishlist.completed)
          })
        }
      );

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not save wishlist to server.' };
      }
      return { ok: true, wishlist: data.wishlist };
    } catch (err) {
      console.error('Wishlist sync error:', err);
      return { ok: false, error: 'Network error while saving wishlist.' };
    }
  },

  /* --- Rooms, Exclusions, Draw, Match Reveal & Anonymous Chat --- */
  setActiveRoomId(roomCode) {
    if (roomCode) {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_ROOM, roomCode);
    } else {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_ROOM);
    }
  },

  getActiveRoomId() {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_ROOM);
  },

  setActiveParticipantId(participantId) {
    if (participantId) {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_PARTICIPANT, participantId);
    } else {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_PARTICIPANT);
    }
  },

  getActiveParticipantId() {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_PARTICIPANT);
  },

  _normalizeRoom(apiRoom) {
    return {
      id: apiRoom.room_code,
      roomId: apiRoom.room_id,
      roomName: apiRoom.room_name,
      organizerId: apiRoom.organizer_id,
      organizerName: apiRoom.organizer_name,
      budget: Number(apiRoom.budget),
      currency: apiRoom.currency,
      revealDate: apiRoom.reveal_date,
      note: apiRoom.note || '',
      invitationCode: apiRoom.room_code,
      drawStatus: apiRoom.status === 'DRAWN' ? 'completed' : 'pending',
      participants: (apiRoom.participants || []).map(p => ({
        userId: p.participant_id,
        accountUserId: p.user_id || '',
        name: p.participant_name,
        city: p.city || '',
        address: p.address || '',
        isOrganizer: Boolean(p.is_organizer),
        wishlistItems: Array.isArray(p.wishlist_items) ? p.wishlist_items : Array(10).fill(null),
        wishlistCount: Number(p.wishlist_count || 0),
        wishlistCompleted: Boolean(p.wishlist_completed),
        exclusions: p.exclusions || [],
        joinedAt: p.joined_at
      })),
      createdAt: apiRoom.created_at
    };
  },

  async getRoom(roomCode) {
    try {
      const response = await fetch(`${API_BASE_URL}/rooms/${encodeURIComponent(roomCode)}`);
      const data = await response.json();
      if (!response.ok || !data.success) {
        return null;
      }
      return this._normalizeRoom(data.room);
    } catch (err) {
      console.error('Failed to fetch room:', err);
      return null;
    }
  },

  async createRoom({ roomName, organizerName, organizerCity, organizerAddress, budget, currency, revealDate, note }) {
    const session = this.getSession();
    if (!session) return { ok: false, error: 'Please sign in first.' };

    try {
      const response = await fetch(`${API_BASE_URL}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: session.id,
          room_name: roomName.trim(),
          organizer_name: organizerName.trim(),
          organizer_city: organizerCity.trim(),
          organizer_address: organizerAddress.trim(),
          budget: Number(budget),
          currency,
          reveal_date: revealDate,
          note: (note || '').trim()
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not create room.' };
      }

      const participantId = data.participant ? data.participant.participant_id : '';
      this.setActiveRoomId(data.room_code);
      if (participantId) {
        this.setActiveParticipantId(participantId);
      }
      this.rememberUserRoom(session.id, data.room_code, participantId);

      const currentWl = this.getCurrentWishlist();
      if (currentWl.items.some(Boolean)) {
        await this.syncWishlistToBackend(currentWl);
      }

      const fullRoom = await this.getRoom(data.room_code);
      return { ok: true, room: fullRoom || this._normalizeRoom(data.room) };
    } catch (err) {
      console.error('Create room error:', err);
      return { ok: false, error: 'Network error while creating room.' };
    }
  },

  async joinRoom({ code, participantName, city, address }) {
    const session = this.getSession();
    if (!session) return { ok: false, error: 'Please sign in first.' };

    const cleanCode = code.trim().toUpperCase();
    try {
      const response = await fetch(`${API_BASE_URL}/rooms/${encodeURIComponent(cleanCode)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: session.id,
          participant_name: participantName.trim(),
          city: city.trim(),
          address: address.trim()
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not join room.' };
      }

      const participantId = data.participant ? data.participant.participant_id : '';
      this.setActiveRoomId(cleanCode);
      if (participantId) {
        this.setActiveParticipantId(participantId);
      }
      this.rememberUserRoom(session.id, cleanCode, participantId);

      if (!data.already_joined) {
        const currentWl = this.getCurrentWishlist();
        if (currentWl.items.some(Boolean)) {
          await this.syncWishlistToBackend(currentWl);
        }
      }

      const fullRoom = await this.getRoom(cleanCode);
      return { ok: true, room: fullRoom, alreadyJoined: Boolean(data.already_joined) };
    } catch (err) {
      console.error('Join room error:', err);
      return { ok: false, error: 'Network error while joining room.' };
    }
  },

  async saveExclusions(roomCode, participantId, excludedUserIds) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(participantId)}/exclusions`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            exclusions: excludedUserIds
          })
        }
      );

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not save exclusions.' };
      }
      return { ok: true, exclusions: data.exclusions };
    } catch (err) {
      console.error('Save exclusions error:', err);
      return { ok: false, error: 'Network error while saving exclusions.' };
    }
  },

  async runDraw(roomCode, organizerId) {
    try {
      const response = await fetch(`${API_BASE_URL}/rooms/${encodeURIComponent(roomCode)}/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizer_id: organizerId
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not complete the Secret Santa draw.' };
      }
      return { ok: true, data };
    } catch (err) {
      console.error('Run draw error:', err);
      return { ok: false, error: 'Network error while running the draw.' };
    }
  },

  async getMatch(roomCode, participantId) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(participantId)}/match`
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not load your Secret Santa match.' };
      }
      return { ok: true, match: data.match };
    } catch (err) {
      console.error('Get match error:', err);
      return { ok: false, error: 'Network error while fetching your match.' };
    }
  },

  async getMessages(roomCode, participantId, direction = 'to_giftee') {
    try {
      const url = `${API_BASE_URL}/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(participantId)}/messages?direction=${encodeURIComponent(direction)}`;
      const response = await fetch(url);
      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not load messages.' };
      }
      return { ok: true, peerLabel: data.peer_label, messages: data.messages || [] };
    } catch (err) {
      console.error('Get messages error:', err);
      return { ok: false, error: 'Network error while loading messages.' };
    }
  },

  async sendMessage(roomCode, participantId, direction, text) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(participantId)}/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ direction, text })
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        return { ok: false, error: data.message || 'Could not send message.' };
      }
      return { ok: true, message: data.message };
    } catch (err) {
      console.error('Send message error:', err);
      return { ok: false, error: 'Network error while sending message.' };
    }
  }
};

/* ==========================================================================
   2. Application State & UI Helpers
   ========================================================================== */
let pendingAuthAction = null;
let lastCreatedRoom = null;
let cachedMatch = null;

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'error' ? 'toast-error' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3800);
}

function openModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) {
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }
}

function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) {
    el.classList.add('hidden');
    document.body.style.overflow = '';
  }
}

function formatDate(dateStr) {
  if (!dateStr) return 'Dec 25, 2026';
  const date = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

async function copyTextToClipboard(text, successMsg = 'Copied to clipboard!') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const temp = document.createElement('textarea');
    temp.value = text;
    document.body.appendChild(temp);
    temp.select();
    document.execCommand('copy');
    temp.remove();
    showToast(successMsg);
  }
}

/* ==========================================================================
   3. Permanent Christmas Countdown Widget (Target: Dec 25, 2026)
   ========================================================================== */
function initCountdown() {
  const target = new Date('2026-12-25T00:00:00').getTime();
  const daysEl = document.getElementById('cd-days');
  const hoursEl = document.getElementById('cd-hours');
  const minsEl = document.getElementById('cd-minutes');
  const secsEl = document.getElementById('cd-seconds');
  const timerWrap = document.getElementById('countdown-timer');
  const arrivedEl = document.getElementById('countdown-arrived');
  const subEl = document.getElementById('countdown-sub');

  const pad = n => String(n).padStart(2, '0');

  function update() {
    const diff = target - Date.now();
    if (diff <= 0) {
      timerWrap.classList.add('hidden');
      arrivedEl.classList.remove('hidden');
      subEl.textContent = 'Christmas is here!';
      return;
    }

    daysEl.textContent = pad(Math.floor(diff / (1000 * 60 * 60 * 24)));
    hoursEl.textContent = pad(Math.floor((diff / (1000 * 60 * 60)) % 24));
    minsEl.textContent = pad(Math.floor((diff / (1000 * 60)) % 60));
    secsEl.textContent = pad(Math.floor((diff / 1000) % 60));
  }

  update();
  setInterval(update, 1000);
}

/* ==========================================================================
   4. Lively Falling Snowflakes & Santa Reindeer Sleigh Animations
   ========================================================================== */
function initSnowfall() {
  const canvas = document.getElementById('snow-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  const flakeCount = Math.min(95, Math.floor(width / 14));
  const flakes = Array.from({ length: flakeCount }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: Math.random() * 3.6 + 1.8,
    speedY: Math.random() * 1.15 + 0.55,
    swayAmp: Math.random() * 0.9 + 0.3,
    swayAngle: Math.random() * Math.PI * 2,
    swaySpeed: Math.random() * 0.025 + 0.01,
    opacity: Math.random() * 0.55 + 0.35
  }));

  window.addEventListener('resize', () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  function draw() {
    ctx.clearRect(0, 0, width, height);
    flakes.forEach(f => {
      f.swayAngle += f.swaySpeed;
      f.x += Math.sin(f.swayAngle) * f.swayAmp;
      f.y += f.speedY;

      ctx.save();
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${f.opacity})`;
      ctx.shadowColor = 'rgba(130, 190, 255, 0.7)';
      ctx.shadowBlur = 6;
      ctx.fill();
      ctx.restore();

      if (f.y > height + 8) {
        f.y = -8;
        f.x = Math.random() * width;
      }
      if (f.x > width + 8) f.x = -8;
      if (f.x < -8) f.x = width + 8;
    });
    requestAnimationFrame(draw);
  }

  draw();
}

function initSantaSleigh() {
  const track = document.querySelector('.santa-sleigh-track');
  if (!track) return;

  // Vary Santa's flight altitude slightly on each pass
  track.addEventListener('animationiteration', () => {
    const randomTop = Math.floor(Math.random() * 36) + 8;
    track.style.top = `${randomTop}px`;
  });

  // Pause sleigh animation when tab is hidden to save GPU/battery
  document.addEventListener('visibilitychange', () => {
    track.style.animationPlayState = document.hidden ? 'paused' : 'running';
  });
}

function triggerSantaFlyby() {
  const track = document.querySelector('.santa-sleigh-track');
  if (!track) return;
  track.style.animation = 'none';
  void track.offsetWidth; // Force reflow to restart flight immediately
  track.style.animation = '';
}

/* ==========================================================================
   5. Wishlist Rendering & Interaction (10 Gift Boxes)
   ========================================================================== */
function renderWishlist() {
  const grid = document.getElementById('wishlist-grid');
  const progressText = document.getElementById('wishlist-progress-text');
  const progressFill = document.getElementById('wishlist-progress-fill');
  const completeBadge = document.getElementById('wishlist-complete-badge');
  const validationMsg = document.getElementById('wishlist-validation-msg');

  const wishlist = DataService.getCurrentWishlist();
  const filledCount = wishlist.items.filter(Boolean).length;

  progressText.textContent = `Your Wishlist: ${filledCount}/10 Gifts Filled`;
  progressFill.style.width = `${(filledCount / 10) * 100}%`;

  if (wishlist.completed && filledCount >= 4) {
    completeBadge.classList.remove('hidden');
    validationMsg.textContent = 'Your wishlist is wrapped and ready for the Secret Santa draw!';
  } else {
    completeBadge.classList.add('hidden');
    validationMsg.textContent =
      filledCount < 4
        ? `Add ${4 - filledCount} more wish${4 - filledCount === 1 ? '' : 'es'} to unlock the Secret Santa draw.`
        : 'You have 4+ wishes! Click "Mark Wishlist Complete" when you are ready.';
  }

  grid.innerHTML = '';
  wishlist.items.forEach((item, index) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `gift-box-card ${item ? 'filled' : ''}`;
    card.setAttribute(
      'aria-label',
      item ? `Edit gift box ${index + 1}: ${item.name}` : `Add wish to gift box ${index + 1}`
    );

    if (item) {
      card.innerHTML = `
        <span class="gift-box-number">#${index + 1}</span>
        <i class="fa-solid fa-gift gift-box-icon"></i>
        <span class="gift-box-title"></span>
        ${item.price ? `<span class="gift-box-price"></span>` : ''}
      `;
      card.querySelector('.gift-box-title').textContent = item.name;
      if (item.price) {
        card.querySelector('.gift-box-price').textContent = item.price;
      }
    } else {
      card.innerHTML = `
        <span class="gift-box-number">#${index + 1}</span>
        <i class="fa-solid fa-box-open gift-box-icon"></i>
        <span class="gift-box-title">Empty Gift Box</span>
        <span class="gift-box-empty-label">Click to add a wish</span>
      `;
    }

    card.addEventListener('click', () => openWishlistModal(index, item));
    grid.appendChild(card);
  });
}

function openWishlistModal(index, item) {
  document.getElementById('wish-slot-index').value = index;
  document.getElementById('wishlist-box-label').textContent = `Gift Box #${index + 1}`;
  document.getElementById('wishlist-modal-title').textContent = item
    ? 'Edit Your Christmas Wish'
    : 'Add a Christmas Wish';
  document.getElementById('wish-name').value = item ? item.name : '';
  document.getElementById('wish-desc').value = item ? item.description : '';
  document.getElementById('wish-price').value = item ? item.price : '';
  document.getElementById('wish-url').value = item ? item.url : '';
  document.getElementById('wish-error').classList.add('hidden');

  const deleteBtn = document.getElementById('btn-delete-wish');
  deleteBtn.classList.toggle('hidden', !item);
  openModal('modal-wishlist-item');
}

/* ==========================================================================
   6. Auth UI & Live Room Dashboard Rendering
   ========================================================================== */
function updateAuthUI() {
  const session = DataService.getSession();
  const guestNav = document.getElementById('nav-auth-guest');
  const userNav = document.getElementById('nav-auth-user');
  const userLabel = document.getElementById('nav-user-label');

  if (session) {
    guestNav.classList.add('hidden');
    userNav.classList.remove('hidden');
    userLabel.textContent = session.fullName;
  } else {
    guestNav.classList.remove('hidden');
    userNav.classList.add('hidden');
  }

  renderWishlist();
  renderRoomDashboard();
}

function requireAuth(actionType) {
  const session = DataService.getSession();
  if (session) return true;

  pendingAuthAction = actionType;
  showToast('Please sign in or register to create or join a Secret Santa room.', 'error');
  openModal('modal-signin');
  return false;
}

async function renderRoomDashboard() {
  const section = document.getElementById('room-dashboard');
  const navRoomItem = document.getElementById('nav-room-item');
  const session = DataService.getSession();
  const activeRoomCode = DataService.getActiveRoomId();
  const activeParticipantId = DataService.getActiveParticipantId();

  if (!session || !activeRoomCode) {
    section.classList.add('hidden');
    navRoomItem.classList.add('hidden');
    cachedMatch = null;
    return;
  }

  const room = await DataService.getRoom(activeRoomCode);
  if (!room) {
    section.classList.add('hidden');
    navRoomItem.classList.add('hidden');
    cachedMatch = null;
    return;
  }

  const currentParticipant =
    room.participants.find(p => p.userId === activeParticipantId) ||
    room.participants.find(p => p.accountUserId && p.accountUserId === session.id) ||
    room.participants[0];

  if (!currentParticipant) {
    section.classList.add('hidden');
    navRoomItem.classList.add('hidden');
    return;
  }

  const myParticipantId = currentParticipant.userId;
  if (myParticipantId !== activeParticipantId) {
    DataService.setActiveParticipantId(myParticipantId);
    DataService.rememberUserRoom(session.id, activeRoomCode, myParticipantId);
  }

  if (currentParticipant.wishlistItems && currentParticipant.wishlistItems.some(Boolean)) {
    const padded = Array.from({ length: 10 }, (_, i) => currentParticipant.wishlistItems[i] || null);
    DataService._saveLocalWishlist(session.id, {
      items: padded,
      completed: currentParticipant.wishlistCompleted
    });
    renderWishlist();
  }

  section.classList.remove('hidden');
  navRoomItem.classList.remove('hidden');

  const symbol = CURRENCY_SYMBOLS[room.currency] || '$';
  document.getElementById('dash-room-name').textContent = room.roomName;
  document.getElementById('dash-room-note').textContent =
    room.note || 'Gather your wishes and get ready for a joyful gift exchange.';
  document.getElementById('dash-room-code').textContent = room.invitationCode;
  document.getElementById('dash-budget').textContent = `${symbol}${room.budget} (${room.currency})`;
  document.getElementById('dash-reveal-date').textContent = formatDate(room.revealDate);
  document.getElementById('dash-participant-count').textContent = `${room.participants.length} Joined`;
  document.getElementById('dash-draw-status').textContent =
    room.drawStatus === 'completed' ? 'Draw Completed' : 'Waiting for Draw';

  const listEl = document.getElementById('dash-participant-list');
  listEl.innerHTML = '';
  let readyCount = 0;

  room.participants.forEach(p => {
    const isReady = p.wishlistCompleted && p.wishlistCount >= 4;
    if (isReady) readyCount++;

    let statusText = 'Joined';
    let statusClass = 'status-joined';
    if (room.drawStatus === 'completed') {
      statusText = 'Draw Complete';
      statusClass = 'status-ready';
    } else if (isReady) {
      statusText = 'Ready for Draw';
      statusClass = 'status-ready';
    } else if (p.wishlistCount >= 4) {
      statusText = 'Wishlist Completed';
      statusClass = 'status-completed';
    } else {
      statusText = `Wishlist Pending (${p.wishlistCount}/4)`;
      statusClass = 'status-pending';
    }

    const li = document.createElement('li');
    li.className = 'participant-item';
    li.innerHTML = `
      <div class="participant-info">
        <div class="participant-name-wrap">
          <i class="fa-regular fa-user"></i>
          <span class="p-name"></span>
          ${p.isOrganizer ? '<span class="role-tag">Organizer</span>' : ''}
          ${p.userId === myParticipantId ? '<span class="role-tag">You</span>' : ''}
        </div>
        <span class="participant-city">
          <i class="fa-solid fa-location-dot"></i>
          <span class="p-city"></span>
        </span>
      </div>
      <span class="status-badge ${statusClass}">${statusText}</span>
    `;
    li.querySelector('.p-name').textContent = p.name;
    li.querySelector('.p-city').textContent = p.city || 'City not set';
    listEl.appendChild(li);
  });

  document.getElementById('dash-readiness-summary').textContent = `${readyCount}/${room.participants.length} Ready`;

  const exclusionsEl = document.getElementById('exclusions-list');
  const otherParticipants = room.participants.filter(p => p.userId !== myParticipantId);
  const myExclusions = new Set(currentParticipant.exclusions || []);
  document.getElementById('exclusion-count-badge').textContent = `${myExclusions.size} Selected`;

  exclusionsEl.innerHTML = '';
  if (otherParticipants.length === 0) {
    exclusionsEl.innerHTML = '<p class="card-helper-text">Invite friends using your room code to set exclusions.</p>';
  } else {
    otherParticipants.forEach(other => {
      const label = document.createElement('label');
      label.className = 'exclusion-option';
      const checked = myExclusions.has(other.userId) ? 'checked' : '';
      const disabled = room.drawStatus === 'completed' ? 'disabled' : '';
      label.innerHTML = `
        <input type="checkbox" value="${other.userId}" ${checked} ${disabled} />
        <span class="ex-name"></span>
      `;
      const citySuffix = other.city ? ` (${other.city})` : '';
      label.querySelector('.ex-name').textContent = `Do not assign me to ${other.name}${citySuffix}`;
      exclusionsEl.appendChild(label);
    });
  }

  document.getElementById('btn-save-exclusions').disabled =
    room.drawStatus === 'completed' || otherParticipants.length === 0;

  const orgCard = document.getElementById('organizer-controls-card');
  const startDrawBtn = document.getElementById('btn-start-draw');
  if (room.organizerId === myParticipantId) {
    orgCard.classList.remove('hidden');
    startDrawBtn.disabled = room.drawStatus === 'completed';
    startDrawBtn.innerHTML =
      room.drawStatus === 'completed'
        ? '<i class="fa-solid fa-check"></i> Draw Completed'
        : '<i class="fa-solid fa-sparkles"></i> Start Secret Santa Draw';
  } else {
    orgCard.classList.add('hidden');
  }

  const banner = document.getElementById('draw-result-banner');
  if (room.drawStatus === 'completed') {
    const matchRes = await DataService.getMatch(room.invitationCode, myParticipantId);
    if (matchRes.ok && matchRes.match) {
      cachedMatch = matchRes.match;
      document.getElementById('assigned-recipient-name').textContent = matchRes.match.participant_name;
      document.getElementById('assigned-reveal-date').textContent = formatDate(
        matchRes.match.reveal_date || room.revealDate
      );
      banner.classList.remove('hidden');
    } else {
      cachedMatch = null;
      banner.classList.add('hidden');
    }
  } else {
    cachedMatch = null;
    banner.classList.add('hidden');
  }
}

/* ==========================================================================
   7. Event Listeners & Initialization
   ========================================================================== */
document.addEventListener('DOMContentLoaded', () => {
  initCountdown();
  initSnowfall();
  initSantaSleigh();
  updateAuthUI();

  // Scroll Reveal Observer
  const revealObserver = new IntersectionObserver(
    entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) entry.target.classList.add('visible');
      });
    },
    { threshold: 0.1 }
  );
  document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));

  // Mobile Nav Toggle
  const navToggle = document.getElementById('nav-toggle');
  const navMenu = document.getElementById('nav-menu');
  navToggle.addEventListener('click', () => {
    const isOpen = navMenu.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', String(isOpen));
  });

  navMenu.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => navMenu.classList.remove('open'));
  });

  // Modal Close Handlers
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay && overlay.id !== 'modal-draw-reveal') {
        if (overlay.id === 'modal-secret-chat') stopChatPolling();
        closeModal(overlay.id);
      }
    });
  });

  // Show / Hide Password Toggle
  document.querySelectorAll('.password-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;

      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';

      const icon = btn.querySelector('i');
      icon.classList.toggle('fa-eye', !isHidden);
      icon.classList.toggle('fa-eye-slash', isHidden);
      btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    });
  });

  // Auth Modal Triggers
  document.getElementById('btn-open-signin').addEventListener('click', () => openModal('modal-signin'));
  document.getElementById('btn-open-register').addEventListener('click', () => openModal('modal-register'));
  document.getElementById('btn-footer-register').addEventListener('click', () => openModal('modal-register'));

  document.getElementById('switch-to-signin').addEventListener('click', () => {
    closeModal('modal-register');
    openModal('modal-signin');
  });

  document.getElementById('switch-to-register').addEventListener('click', () => {
    closeModal('modal-signin');
    openModal('modal-register');
  });

  document.getElementById('btn-logout').addEventListener('click', () => {
    stopChatPolling();
    DataService.logout();
    cachedMatch = null;
    updateAuthUI();
    showToast('You have signed out. Happy holidays!');
  });

  // Edit Profile Modal
  document.getElementById('nav-user-name').addEventListener('click', async () => {
    const session = DataService.getSession();
    if (!session) return;

    document.getElementById('profile-name').value = session.fullName || '';
    document.getElementById('profile-email').value = session.email || '';
    document.getElementById('profile-error').classList.add('hidden');

    const roomFields = document.getElementById('profile-room-fields');
    const roomCode = DataService.getActiveRoomId();
    const participantId = DataService.getActiveParticipantId();

    if (roomCode && participantId) {
      roomFields.classList.remove('hidden');
      const room = await DataService.getRoom(roomCode);
      const me = room ? room.participants.find(p => p.userId === participantId) : null;
      document.getElementById('profile-city').value = me ? me.city : '';
      document.getElementById('profile-address').value = me ? me.address : '';
    } else {
      roomFields.classList.add('hidden');
    }

    openModal('modal-edit-profile');
  });

  document.getElementById('form-edit-profile').addEventListener('submit', async e => {
    e.preventDefault();
    const fullName = document.getElementById('profile-name').value.trim();
    const city = document.getElementById('profile-city').value.trim();
    const address = document.getElementById('profile-address').value.trim();
    const inRoom = !document.getElementById('profile-room-fields').classList.contains('hidden');
    const errEl = document.getElementById('profile-error');

    if (!fullName) {
      errEl.textContent = 'Full name is required.';
      errEl.classList.remove('hidden');
      return;
    }
    if (inRoom && (!city || !address)) {
      errEl.textContent = 'City and delivery address are required.';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.updateProfile({ fullName, city, address });
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    closeModal('modal-edit-profile');
    updateAuthUI();
    showToast('Profile updated successfully!');
  });

  function openOtpModal(email) {
    document.getElementById('otp-email').value = email;
    document.getElementById('otp-email-display').textContent = email;
    document.getElementById('otp-code').value = '';
    document.getElementById('otp-error').classList.add('hidden');
    openModal('modal-verify-otp');
  }

  // Register Form
  document.getElementById('form-register').addEventListener('submit', async e => {
    e.preventDefault();
    const fullName = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const confirm = document.getElementById('reg-confirm').value;
    const errEl = document.getElementById('reg-error');

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const hasMinLength = password.length >= 8;
    const hasUppercase = /[A-Z]/.test(password);
    const hasNumber = /[0-9]/.test(password);

    if (!fullName || !email || !password || !confirm) {
      errEl.textContent = 'Please complete all fields.';
      errEl.classList.remove('hidden');
      return;
    }
    if (!emailRegex.test(email)) {
      errEl.textContent = 'Please enter a valid email address.';
      errEl.classList.remove('hidden');
      return;
    }
    if (!hasMinLength || !hasUppercase || !hasNumber) {
      const weakMsg =
        'Weak password! Your password must be at least 8 characters long and include at least one uppercase letter and one number.';
      alert(weakMsg);
      errEl.textContent = weakMsg;
      errEl.classList.remove('hidden');
      return;
    }
    if (password !== confirm) {
      errEl.textContent = 'Passwords do not match.';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.registerUser({ fullName, email, password });
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    e.target.reset();
    closeModal('modal-register');

    if (res.requiresVerification) {
      showToast('Verification code sent! Check your email inbox.');
      openOtpModal(res.email);
      return;
    }

    updateAuthUI();
    showToast(`Welcome to Secret Santa, ${res.user.fullName}!`);
    handlePendingAuthAction();
  });

  // Sign In Form
  document.getElementById('form-signin').addEventListener('submit', async e => {
    e.preventDefault();
    const email = document.getElementById('signin-email').value.trim();
    const password = document.getElementById('signin-password').value;
    const errEl = document.getElementById('signin-error');

    if (!email || !password) {
      errEl.textContent = 'Please enter both your email and password.';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.loginUser({ email, password });
    if (!res.ok) {
      if (res.requiresVerification) {
        closeModal('modal-signin');
        showToast('Please verify your email with the 6-digit OTP first.', 'error');
        openOtpModal(res.email);
        return;
      }
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    e.target.reset();
    closeModal('modal-signin');
    updateAuthUI();
    showToast(`Welcome back, ${res.user.fullName}!`);
    handlePendingAuthAction();
  });

  // Verify Email OTP Form
  document.getElementById('form-verify-otp').addEventListener('submit', async e => {
    e.preventDefault();
    const email = document.getElementById('otp-email').value.trim();
    const otp = document.getElementById('otp-code').value.trim();
    const errEl = document.getElementById('otp-error');

    if (!otp || otp.length < 6) {
      errEl.textContent = 'Please enter the 6-digit code from your email.';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.verifyOtp({ email, otp });
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    closeModal('modal-verify-otp');
    showToast('Email verified! You can now sign in.');
    document.getElementById('signin-email').value = email;
    openModal('modal-signin');
  });

  // Resend OTP Button
  document.getElementById('btn-resend-otp').addEventListener('click', async () => {
    const email = document.getElementById('otp-email').value.trim();
    if (!email) return;
    const res = await DataService.resendOtp(email);
    showToast(res.ok ? res.message : res.error, res.ok ? 'success' : 'error');
  });

  // Forgot Password Flow
  document.getElementById('btn-open-forgot-password').addEventListener('click', () => {
    const prefillEmail = document.getElementById('signin-email').value.trim();
    document.getElementById('forgot-email').value = prefillEmail;
    document.getElementById('form-forgot-request').classList.remove('hidden');
    document.getElementById('form-forgot-confirm').classList.add('hidden');
    document.getElementById('forgot-request-error').classList.add('hidden');
    document.getElementById('forgot-confirm-error').classList.add('hidden');
    closeModal('modal-signin');
    openModal('modal-forgot-password');
  });

  document.getElementById('switch-forgot-to-signin').addEventListener('click', () => {
    closeModal('modal-forgot-password');
    openModal('modal-signin');
  });

  document.getElementById('form-forgot-request').addEventListener('submit', async e => {
    e.preventDefault();
    const email = document.getElementById('forgot-email').value.trim();
    const errEl = document.getElementById('forgot-request-error');

    if (!email) {
      errEl.textContent = 'Please enter your email address.';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.forgotPassword(email);
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    document.getElementById('forgot-email-display').textContent = email;
    document.getElementById('forgot-otp').value = '';
    document.getElementById('forgot-new-password').value = '';
    document.getElementById('form-forgot-request').classList.add('hidden');
    document.getElementById('form-forgot-confirm').classList.remove('hidden');
    showToast('Reset code sent! Check your email inbox.');
  });

  document.getElementById('form-forgot-confirm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = document.getElementById('forgot-email').value.trim();
    const otp = document.getElementById('forgot-otp').value.trim();
    const newPassword = document.getElementById('forgot-new-password').value;
    const errEl = document.getElementById('forgot-confirm-error');

    if (!otp || otp.length < 6) {
      errEl.textContent = 'Please enter the 6-digit reset code from your email.';
      errEl.classList.remove('hidden');
      return;
    }
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      errEl.textContent = 'Password must be at least 8 characters and include 1 uppercase letter and 1 number.';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.confirmForgotPassword({ email, otp, newPassword });
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    closeModal('modal-forgot-password');
    document.getElementById('signin-email').value = email;
    document.getElementById('signin-password').value = '';
    openModal('modal-signin');
    showToast('Password updated! You can now sign in.');
  });

  function handlePendingAuthAction() {
    if (pendingAuthAction === 'create') {
      pendingAuthAction = null;
      openCreateRoomModal();
    } else if (pendingAuthAction === 'join') {
      pendingAuthAction = null;
      openJoinRoomModal();
    }
  }

  // Hero CTAs
  function openCreateRoomModal() {
    const session = DataService.getSession();
    document.getElementById('room-organizer').value = session ? session.fullName : '';
    document.getElementById('room-organizer-city').value = '';
    document.getElementById('room-organizer-address').value = '';
    document.getElementById('room-reveal-date').value = '2026-12-25';
    document.getElementById('room-currency').value = 'USD';
    document.getElementById('create-room-error').classList.add('hidden');
    openModal('modal-create-room');
  }

  function openJoinRoomModal() {
    const session = DataService.getSession();
    document.getElementById('join-name').value = session ? session.fullName : '';
    document.getElementById('join-code').value = '';
    document.getElementById('join-city').value = '';
    document.getElementById('join-address').value = '';
    document.getElementById('join-room-error').classList.add('hidden');
    openModal('modal-join-room');
  }

  document.getElementById('btn-hero-create').addEventListener('click', () => {
    if (requireAuth('create')) openCreateRoomModal();
  });

  document.getElementById('btn-hero-join').addEventListener('click', () => {
    if (requireAuth('join')) openJoinRoomModal();
  });

  // Create Room Form (City & Delivery Address Mandatory)
  document.getElementById('form-create-room').addEventListener('submit', async e => {
    e.preventDefault();
    const roomName = document.getElementById('room-name').value.trim();
    const organizerName = document.getElementById('room-organizer').value.trim();
    const organizerCity = document.getElementById('room-organizer-city').value.trim();
    const organizerAddress = document.getElementById('room-organizer-address').value.trim();
    const budget = document.getElementById('room-budget').value;
    const currency = document.getElementById('room-currency').value;
    const revealDate = document.getElementById('room-reveal-date').value;
    const note = document.getElementById('room-note').value;
    const errEl = document.getElementById('create-room-error');

    if (
      !roomName ||
      !organizerName ||
      !organizerCity ||
      !organizerAddress ||
      !budget ||
      Number(budget) <= 0 ||
      !currency ||
      !revealDate
    ) {
      errEl.textContent = 'Please fill in all required fields (including your city, delivery address, and gift budget).';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.createRoom({
      roomName,
      organizerName,
      organizerCity,
      organizerAddress,
      budget,
      currency,
      revealDate,
      note
    });
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    lastCreatedRoom = res.room;
    errEl.classList.add('hidden');
    e.target.reset();
    closeModal('modal-create-room');
    document.getElementById('generated-room-code').textContent = res.room.invitationCode;
    openModal('modal-room-success');
    await renderRoomDashboard();
  });

  // Room Success Modal Actions
  document.getElementById('btn-copy-generated-code').addEventListener('click', () => {
    if (lastCreatedRoom) {
      copyTextToClipboard(lastCreatedRoom.invitationCode, 'Room code copied!');
    }
  });

  document.getElementById('btn-share-invitation').addEventListener('click', async () => {
    if (!lastCreatedRoom) return;
    const shareText = `You're invited to "${lastCreatedRoom.roomName}" on Secret Santa! Use invitation code ${lastCreatedRoom.invitationCode} to join.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Secret Santa Invitation', text: shareText });
      } catch {
        // User cancelled share dialog
      }
    } else {
      copyTextToClipboard(shareText, 'Invitation copied to clipboard!');
    }
  });

  document.getElementById('btn-go-to-dashboard').addEventListener('click', () => {
    closeModal('modal-room-success');
    document.getElementById('room-dashboard').scrollIntoView({ behavior: 'smooth' });
  });

  // Join Room Form (City & Delivery Address Mandatory)
  document.getElementById('form-join-room').addEventListener('submit', async e => {
    e.preventDefault();
    const code = document.getElementById('join-code').value.trim();
    const participantName = document.getElementById('join-name').value.trim();
    const city = document.getElementById('join-city').value.trim();
    const address = document.getElementById('join-address').value.trim();
    const errEl = document.getElementById('join-room-error');

    if (!code || !participantName || !city || !address) {
      errEl.textContent = 'Please enter the room invitation code, your name, your city, and your delivery address.';
      errEl.classList.remove('hidden');
      return;
    }

    const res = await DataService.joinRoom({ code, participantName, city, address });
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    closeModal('modal-join-room');
    await renderRoomDashboard();
    showToast(
      res.alreadyJoined ? `Welcome back to ${res.room.roomName}!` : `You joined ${res.room.roomName}!`
    );
    document.getElementById('room-dashboard').scrollIntoView({ behavior: 'smooth' });
  });

  // Dashboard Actions
  document.getElementById('btn-dash-copy-code').addEventListener('click', () => {
    const code = document.getElementById('dash-room-code').textContent;
    copyTextToClipboard(code, 'Room invitation code copied!');
  });

  document.getElementById('btn-switch-room').addEventListener('click', () => {
    stopChatPolling();
    DataService.setActiveRoomId(null);
    DataService.setActiveParticipantId(null);
    cachedMatch = null;
    renderRoomDashboard();
    showToast('Closed room view. You can create or join another room anytime.');
  });

  // Save Exclusions (Live PUT /exclusions)
  document.getElementById('btn-save-exclusions').addEventListener('click', async () => {
    const roomCode = DataService.getActiveRoomId();
    const participantId = DataService.getActiveParticipantId();
    if (!roomCode || !participantId) return;

    const checkedBoxes = Array.from(
      document.querySelectorAll('#exclusions-list input[type="checkbox"]:checked')
    ).map(cb => cb.value);

    const res = await DataService.saveExclusions(roomCode, participantId, checkedBoxes);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }

    await renderRoomDashboard();
    showToast('Your gift exclusions have been saved!');
  });

  // Start Secret Santa Draw (Live POST /draw + GET /match)
  document.getElementById('btn-start-draw').addEventListener('click', async () => {
    const roomCode = DataService.getActiveRoomId();
    const participantId = DataService.getActiveParticipantId();
    const alertEl = document.getElementById('draw-validation-msg');
    const readyCheck = document.getElementById('organizer-ready-check');

    alertEl.classList.add('hidden');
    if (!roomCode || !participantId) return;

    if (!readyCheck.checked) {
      alertEl.textContent = 'Please confirm that everyone has joined and is ready before starting the draw.';
      alertEl.classList.remove('hidden');
      return;
    }

    const drawRes = await DataService.runDraw(roomCode, participantId);
    if (!drawRes.ok) {
      alertEl.textContent = drawRes.error;
      alertEl.classList.remove('hidden');
      return;
    }

    const animState = document.getElementById('draw-animating-state');
    const doneState = document.getElementById('draw-complete-state');
    animState.classList.remove('hidden');
    doneState.classList.add('hidden');
    openModal('modal-draw-reveal');

    const matchRes = await DataService.getMatch(roomCode, participantId);

    setTimeout(async () => {
      document.getElementById('modal-revealed-name').textContent =
        matchRes.ok && matchRes.match ? matchRes.match.participant_name : 'Your Match';
      animState.classList.add('hidden');
      doneState.classList.remove('hidden');
      triggerSantaFlyby();
      await renderRoomDashboard();
    }, 1500);
  });

  // View Assigned Recipient's Wishlist & Delivery Location (Live GET /match)
  document.getElementById('btn-view-recipient-wishlist').addEventListener('click', async () => {
    const roomCode = DataService.getActiveRoomId();
    const participantId = DataService.getActiveParticipantId();
    if (!roomCode || !participantId) return;

    let match = cachedMatch;
    if (!match) {
      const res = await DataService.getMatch(roomCode, participantId);
      if (!res.ok || !res.match) {
        showToast(res.error || 'Could not load your match details.', 'error');
        return;
      }
      match = res.match;
      cachedMatch = match;
    }

    const items = (match.wishlist_items || []).filter(Boolean);
    document.getElementById('recipient-wl-title').textContent = `${match.participant_name}'s Wishlist`;

    const shippingEl = document.getElementById('recipient-shipping-card');
    shippingEl.innerHTML = `
      <div><strong><i class="fa-solid fa-location-dot"></i> City:</strong> <span class="ship-city"></span></div>
      <div><strong><i class="fa-solid fa-house"></i> Delivery Address:</strong> <span class="ship-address"></span></div>
    `;
    shippingEl.querySelector('.ship-city').textContent = match.city || 'Not provided';
    shippingEl.querySelector('.ship-address').textContent = match.address || 'Not provided';

    const container = document.getElementById('recipient-wishlist-items');
    container.innerHTML = '';

    if (items.length === 0) {
      container.innerHTML = '<p class="card-helper-text">No wishlist items found yet.</p>';
    } else {
      items.forEach(item => {
        const card = document.createElement('div');
        card.className = 'recipient-wish-card';
        card.innerHTML = `
          <h4 class="rw-name"></h4>
          <p class="rw-desc"></p>
          <div class="recipient-wish-meta"></div>
        `;
        card.querySelector('.rw-name').textContent = item.name;
        card.querySelector('.rw-desc').textContent = item.description || 'No additional notes.';
        const meta = card.querySelector('.recipient-wish-meta');
        if (item.price) {
          const span = document.createElement('span');
          span.textContent = `Est. ${item.price}`;
          meta.appendChild(span);
        }
        if (item.url) {
          const link = document.createElement('a');
          link.href = item.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'View Product Link';
          link.style.textDecoration = 'underline';
          meta.appendChild(link);
        }
        container.appendChild(card);
      });
    }

    openModal('modal-recipient-wishlist');
  });

  // Anonymous Post-Draw Chat
  let activeChatDirection = 'to_giftee';
  let chatPollTimer = null;

  async function loadChatThread() {
    const roomCode = DataService.getActiveRoomId();
    const participantId = DataService.getActiveParticipantId();
    const listEl = document.getElementById('chat-messages-list');
    const subEl = document.getElementById('chat-peer-subtitle');
    if (!roomCode || !participantId || !listEl) return;

    const res = await DataService.getMessages(roomCode, participantId, activeChatDirection);
    if (!res.ok) {
      listEl.innerHTML = `<p class="card-helper-text">${res.error}</p>`;
      return;
    }

    subEl.textContent =
      activeChatDirection === 'from_santa'
        ? 'Your Secret Santa stays anonymous here.'
        : `Chatting with ${res.peerLabel} (they see you as "Your Secret Santa").`;

    if (!res.messages.length) {
      listEl.innerHTML = '<p class="card-helper-text">No messages yet. Say hi!</p>';
      return;
    }

    listEl.innerHTML = '';
    res.messages.forEach(msg => {
      const bubble = document.createElement('div');
      bubble.className = `chat-bubble ${msg.is_mine ? 'mine' : ''}`;
      bubble.innerHTML = `<div class="chat-meta"></div><div class="chat-body"></div>`;
      bubble.querySelector('.chat-meta').textContent = msg.sender_label;
      bubble.querySelector('.chat-body').textContent = msg.text;
      listEl.appendChild(bubble);
    });
    listEl.scrollTop = listEl.scrollHeight;
  }

  function stopChatPolling() {
    if (chatPollTimer) {
      clearInterval(chatPollTimer);
      chatPollTimer = null;
    }
  }

  document.getElementById('btn-open-secret-chat').addEventListener('click', async () => {
    activeChatDirection = 'to_giftee';
    document.querySelectorAll('.chat-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.chatDir === activeChatDirection);
    });
    openModal('modal-secret-chat');
    await loadChatThread();
    stopChatPolling();
    chatPollTimer = setInterval(loadChatThread, 10000);
  });

  document.querySelectorAll('.chat-tab').forEach(tab => {
    tab.addEventListener('click', async () => {
      activeChatDirection = tab.dataset.chatDir;
      document.querySelectorAll('.chat-tab').forEach(t => {
        t.classList.toggle('active', t.dataset.chatDir === activeChatDirection);
      });
      await loadChatThread();
    });
  });

  document.querySelectorAll('[data-close-modal="modal-secret-chat"]').forEach(btn => {
    btn.addEventListener('click', stopChatPolling);
  });

  document.getElementById('form-secret-chat').addEventListener('submit', async e => {
    e.preventDefault();
    const roomCode = DataService.getActiveRoomId();
    const participantId = DataService.getActiveParticipantId();
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!roomCode || !participantId || !text) return;

    const res = await DataService.sendMessage(roomCode, participantId, activeChatDirection, text);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    input.value = '';
    await loadChatThread();
  });

  // Wishlist Item Form (Unique Items + Live PUT /wishlist)
  document.getElementById('form-wishlist-item').addEventListener('submit', async e => {
    e.preventDefault();
    const index = Number(document.getElementById('wish-slot-index').value);
    const name = document.getElementById('wish-name').value.trim();
    const description = document.getElementById('wish-desc').value.trim();
    const price = document.getElementById('wish-price').value.trim();
    const url = document.getElementById('wish-url').value.trim();
    const errEl = document.getElementById('wish-error');

    if (!name) {
      errEl.textContent = 'Please enter a gift name.';
      errEl.classList.remove('hidden');
      return;
    }

    if (DataService.hasDuplicateWish(name, index)) {
      errEl.textContent = 'You already added this gift to your wishlist. Please enter a unique item.';
      errEl.classList.remove('hidden');
      return;
    }

    const updated = DataService.saveWishlistSlot(index, { name, description, price, url });
    closeModal('modal-wishlist-item');
    renderWishlist();

    const syncRes = await DataService.syncWishlistToBackend(updated);
    if (!syncRes.ok) {
      showToast(syncRes.error, 'error');
      return;
    }

    await renderRoomDashboard();
    showToast(`Gift Box #${index + 1} saved!`);
  });

  document.getElementById('btn-delete-wish').addEventListener('click', async () => {
    const index = Number(document.getElementById('wish-slot-index').value);
    const updated = DataService.saveWishlistSlot(index, null);
    closeModal('modal-wishlist-item');
    renderWishlist();

    const syncRes = await DataService.syncWishlistToBackend(updated);
    if (!syncRes.ok) {
      showToast(syncRes.error, 'error');
      return;
    }

    await renderRoomDashboard();
    showToast(`Gift Box #${index + 1} cleared.`);
  });

  document.getElementById('btn-complete-wishlist').addEventListener('click', async () => {
    const res = DataService.markWishlistComplete();
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    renderWishlist();

    const syncRes = await DataService.syncWishlistToBackend(res.wishlist);
    if (!syncRes.ok) {
      showToast(syncRes.error, 'error');
      return;
    }

    await renderRoomDashboard();
    showToast('Your wishlist is marked complete and ready for the draw!');
  });

  // FAQ Accordion
  document.querySelectorAll('.faq-question').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = btn.closest('.faq-item');
      const answer = item.querySelector('.faq-answer');
      const isOpen = item.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(isOpen));
      answer.style.maxHeight = isOpen ? `${answer.scrollHeight}px` : '0';
    });
  });
});
/**
 * Secret Santa — Christmas Extras (drop-in layer, loads AFTER app.js)
 * Adds: icicles, swinging baubles, confetti, sparkle cursor trail, multilingual
 * greetings, shooting stars, clickable snowman & star, Jingle Bells (WebAudio),
 * advent progress bar, festive tab title/favicon, and a working Santa fly-by.
 * Does not modify any of your existing app logic.
 */
(function () {
  'use strict';

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(pointer: fine)').matches;
  const $ = (sel, root = document) => root.querySelector(sel);
  const rand = (a, b) => Math.random() * (b - a) + a;
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  /* ------------------------------------------------------------------
     1. SVG decorations exposed to the stylesheet as CSS variables
     ------------------------------------------------------------------ */
  const SVGS = {
    icicles:
      "<svg xmlns='http://www.w3.org/2000/svg' width='90' height='26' viewBox='0 0 90 26'>" +
      "<polygon points='0,0 4,6 8,0 14,20 22,0 28,12 36,0 44,24 52,0 58,10 66,0 72,18 78,0 84,8 90,0' " +
      "fill='#e8f6ff' stroke='#b9dcf5' stroke-width='0.8'/></svg>",
    snowcap:
      "<svg xmlns='http://www.w3.org/2000/svg' width='60' height='16' viewBox='0 0 60 16'>" +
      "<path d='M0 16 V9 Q7.5 1 15 8 Q22.5 14 30 7 Q37.5 0 45 8 Q52.5 13 60 9 V16 Z' fill='#ffffff' stroke='#d5e8f6' stroke-width='1'/></svg>",
    drift:
      "<svg xmlns='http://www.w3.org/2000/svg' width='60' height='24' viewBox='0 0 60 24'>" +
      "<path d='M0 0 H60 V9 Q52 24 45 11 Q37 24 30 11 Q22 24 15 11 Q7 24 0 9 Z' fill='#ffffff' fill-opacity='0.95'/></svg>",
    hat:
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 34'>" +
      "<path d='M4 28 Q8 4 28 3 Q24 14 36 24 L38 30 Z' fill='#E63946'/>" +
      "<rect x='2' y='25' width='36' height='8' rx='4' fill='#ffffff'/>" +
      "<circle cx='30' cy='4' r='4.5' fill='#ffffff'/></svg>"
  };

  function setSvgVars() {
    const root = document.documentElement;
    Object.entries(SVGS).forEach(([name, svg]) => {
      root.style.setProperty(`--svg-${name}`, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
    });
  }

  /* ------------------------------------------------------------------
     2. Confetti engine (uses the existing #confetti-canvas)
     ------------------------------------------------------------------ */
  const cv = $('#confetti-canvas');
  const cx = cv ? cv.getContext('2d') : null;
  const COLORS = ['#E63946', '#FFD166', '#52E597', '#4CC9F0', '#FFFFFF', '#FF8FA3', '#FFB703'];
  let particles = [];
  let rafId = null;

  function sizeCanvas() {
    if (!cv) return;
    const d = window.devicePixelRatio || 1;
    cv.width = window.innerWidth * d;
    cv.height = window.innerHeight * d;
    cx.setTransform(d, 0, 0, d, 0, 0);
  }

  function tick() {
    particles = particles.filter(p => p.life < p.max && p.y < window.innerHeight + 30);
    cx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (!particles.length) {
      rafId = null;
      return;
    }
    particles.forEach(p => {
      p.vx *= 0.985;
      p.vy = p.vy * 0.985 + 0.18;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.life++;
      cx.save();
      cx.globalAlpha = Math.min(1, (p.max - p.life) / 30);
      cx.translate(p.x, p.y);
      cx.rotate(p.rot);
      cx.fillStyle = p.color;
      if (p.shape === 'c') {
        cx.beginPath();
        cx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
        cx.fill();
      } else {
        cx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      cx.restore();
    });
    rafId = requestAnimationFrame(tick);
  }

  function confetti({ x = window.innerWidth / 2, y = window.innerHeight * 0.4, count = 120,
                      angle = -Math.PI / 2, spread = Math.PI * 2, power = 1 } = {}) {
    if (!cx || reduce) return;
    for (let i = 0; i < count; i++) {
      const a = angle + rand(-spread / 2, spread / 2);
      const s = rand(4, 11) * power;
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        w: rand(6, 11), h: rand(4, 8),
        rot: rand(0, 6), vr: rand(-0.3, 0.3),
        color: pick(COLORS),
        shape: Math.random() < 0.3 ? 'c' : 'r',
        life: 0, max: rand(90, 170)
      });
    }
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  function celebrate() {
    const w = window.innerWidth, h = window.innerHeight;
    confetti({ x: w * 0.15, y: h * 0.9, angle: -Math.PI / 2.6, spread: 1.1, count: 90, power: 1.5 });
    confetti({ x: w * 0.85, y: h * 0.9, angle: -Math.PI + Math.PI / 2.6, spread: 1.1, count: 90, power: 1.5 });
    setTimeout(() => confetti({ x: w / 2, y: h * 0.3, count: 110 }), 250);
  }

  window.launchConfetti = confetti;
  window.celebrateChristmas = celebrate;

  /* The original triggerSantaFlyby looked for a class that doesn't exist in the
     HTML, so nothing flew. Replace it so the real sleigh restarts + confetti pops. */
  window.triggerSantaFlyby = function () {
    const flyer = $('.sleigh-flyer');
    if (flyer) {
      flyer.style.animation = 'none';
      void flyer.offsetWidth;
      flyer.style.animation = '';
    }
    celebrate();
  };

  /* ------------------------------------------------------------------
     3. Navbar: icicles + swinging baubles
     ------------------------------------------------------------------ */
  function initNavDecor() {
    const nav = $('#navbar');
    if (!nav) return;

    const ic = document.createElement('div');
    ic.className = 'icicles';
    ic.setAttribute('aria-hidden', 'true');
    nav.appendChild(ic);

    const wrap = document.createElement('div');
    wrap.className = 'nav-ornaments';
    wrap.setAttribute('aria-hidden', 'true');
    [
      { left: '9%', len: 34, c: '#E63946', delay: '0s' },
      { left: '47%', len: 52, c: '#FFD166', delay: '-1.2s' },
      { left: '63%', len: 30, c: '#2A9D8F', delay: '-2.1s' },
      { left: '90%', len: 44, c: '#7B2CBF', delay: '-0.6s' }
    ].forEach(o => {
      const b = document.createElement('span');
      b.className = 'nav-bauble';
      b.style.left = o.left;
      b.style.setProperty('--len', `${o.len}px`);
      b.style.setProperty('--c', o.c);
      b.style.setProperty('--delay', o.delay);
      wrap.appendChild(b);
    });
    nav.appendChild(wrap);
  }

  /* ------------------------------------------------------------------
     4. Mouse sparkle trail
     ------------------------------------------------------------------ */
  function initSparkleTrail() {
    if (!finePointer || reduce) return;
    let lx = 0, ly = 0;
    const glyphs = ['✦', '✧', '❄', '★'];
    const colors = ['#FFE169', '#FFFFFF', '#FF8FA3', '#9bd0f2', '#7CF0B0'];
    document.addEventListener('mousemove', e => {
      const dx = e.clientX - lx, dy = e.clientY - ly;
      if (dx * dx + dy * dy < 900) return;
      lx = e.clientX;
      ly = e.clientY;
      const s = document.createElement('span');
      s.className = 'trail-spark';
      s.textContent = pick(glyphs);
      s.style.left = `${e.clientX}px`;
      s.style.top = `${e.clientY}px`;
      s.style.color = pick(colors);
      s.style.fontSize = `${rand(10, 18)}px`;
      s.style.setProperty('--dx', `${rand(-14, 14)}px`);
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 900);
    });
  }

  /* ------------------------------------------------------------------
     5. Hero: greetings, shooting stars, clickable snowman & star
     ------------------------------------------------------------------ */
  function initHeroExtras() {
    // Multilingual rotating greeting
    const actions = $('.hero-actions');
    if (actions) {
      const greetings = [
        ['Merry Christmas', 'English'],
        ['Feliz Navidad', 'Español'],
        ['Joyeux Noël', 'Français'],
        ['Frohe Weihnachten', 'Deutsch'],
        ['Buon Natale', 'Italiano'],
        ['メリークリスマス', '日本語'],
        ['क्रिसमस की शुभकामनाएँ', 'हिन्दी'],
        ['క్రిస్మస్ శుభాకాంక్షలు', 'తెలుగు']
      ];
      const el = document.createElement('p');
      el.className = 'greeting-rotator';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i class="fa-solid fa-bell"></i><span class="greet-text"></span><small class="greet-lang"></small>';
      actions.parentNode.insertBefore(el, actions);
      const text = $('.greet-text', el);
      const lang = $('.greet-lang', el);
      let i = 0;
      const show = () => {
        text.textContent = greetings[i][0];
        lang.textContent = greetings[i][1];
      };
      show();
      setInterval(() => {
        text.classList.add('swap');
        setTimeout(() => {
          i = (i + 1) % greetings.length;
          show();
          text.classList.remove('swap');
        }, 350);
      }, 2800);
    }

    // Shooting stars
    const sky = $('.hero-sky');
    if (sky && !reduce) {
      [
        { top: '8%', left: '12%', delay: '2s', dur: '11s' },
        { top: '15%', left: '48%', delay: '6.5s', dur: '13s' }
      ].forEach(o => {
        const s = document.createElement('span');
        s.className = 'shooting-star';
        s.style.top = o.top;
        s.style.left = o.left;
        s.style.animationDelay = o.delay;
        s.style.animationDuration = o.dur;
        sky.appendChild(s);
      });
    }

    // Speech bubble helper
    function say(target, message) {
      const r = target.getBoundingClientRect();
      const b = document.createElement('div');
      b.className = 'say-bubble';
      b.textContent = message;
      b.style.left = `${r.left + r.width / 2}px`;
      b.style.top = `${r.top - 6}px`;
      document.body.appendChild(b);
      setTimeout(() => b.classList.add('out'), 2300);
      setTimeout(() => b.remove(), 2800);
    }

    const snowman = $('.hero-snowman');
    const star = $('.tree-star-top');
    const wrap = $('.hero-tree-wrap');
    let hint = null;

    function placeHint() {
      if (!hint || !snowman || !wrap) return;
      const s = snowman.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      hint.style.left = `${s.left - w.left + s.width / 2}px`;
      hint.style.top = `${s.top - w.top - 6}px`;
    }

    if (snowman && wrap) {
      hint = document.createElement('div');
      hint.className = 'tap-hint';
      hint.textContent = 'Tap me! ☃️';
      wrap.appendChild(hint);
      setTimeout(placeHint, 900);
      window.addEventListener('resize', placeHint);
    }

    function dismissHint() {
      if (hint) {
        hint.classList.add('gone');
        setTimeout(() => hint && hint.remove(), 500);
        hint = null;
      }
    }

    const snowmanLines = [
      'Ho ho ho! Snow much fun! ☃️',
      'Stay frosty, friend ❄️',
      "I'm a snowman of my word!",
      'Carrot noses are in this season 🥕',
      'Make sure you put me on the Nice List!'
    ];
    let line = 0;
    if (snowman) {
      snowman.addEventListener('click', () => {
        dismissHint();
        say(snowman, snowmanLines[line++ % snowmanLines.length]);
        const r = snowman.getBoundingClientRect();
        confetti({ x: r.left + r.width / 2, y: r.top, count: 40, power: 0.7 });
      });
    }
    if (star) {
      star.addEventListener('click', () => {
        dismissHint();
        const r = star.getBoundingClientRect();
        confetti({ x: r.left + r.width / 2, y: r.top + r.height / 2, count: 90 });
        say(star, 'Make a wish! ✨');
      });
    }
  }

  /* ------------------------------------------------------------------
     6. Countdown extras: sleeps-to-go, Santa status, advent bar
     ------------------------------------------------------------------ */
  function initAdvent() {
    const timer = $('#countdown-timer');
    if (!timer) return;

    const bar = document.createElement('div');
    bar.className = 'advent-bar';
    bar.innerHTML = '<span class="advent-fill"></span>';
    const note = document.createElement('div');
    note.className = 'advent-note';
    timer.after(bar, note);
    const fill = $('.advent-fill', bar);

    const target = new Date('2026-12-25T00:00:00').getTime();
    const start = new Date('2026-12-01T00:00:00').getTime();

    function update() {
      const now = Date.now();
      const diff = target - now;
      const pct = Math.max(0, Math.min(100, ((now - start) / (target - start)) * 100));
      fill.style.width = `${pct}%`;
      if (diff <= 0) {
        bar.classList.add('hidden');
        note.textContent = '🎄 Merry Christmas! Time to unwrap the magic.';
        return;
      }
      const sleeps = Math.ceil(diff / 86400000);
      let msg;
      if (sleeps > 14) msg = 'Santa is checking his list… 📜';
      else if (sleeps > 7) msg = 'The elves are wrapping gifts 🎁';
      else if (sleeps > 1) msg = 'Santa is loading the sleigh! 🛷';
      else msg = "Christmas Eve — Santa takes off tonight! 🎅";
      note.textContent = `${sleeps} ${sleeps === 1 ? 'sleep' : 'sleeps'} to go · ${msg}`;
    }
    update();
    setInterval(update, 60000);
  }

  /* ------------------------------------------------------------------
     7. Jingle Bells (synthesised bell tones with WebAudio, no audio files)
     ------------------------------------------------------------------ */
  function initJingle() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'jingle-btn';
    btn.setAttribute('aria-label', 'Play Jingle Bells');
    btn.setAttribute('aria-pressed', 'false');
    btn.title = 'Play Jingle Bells';
    btn.innerHTML = '<i class="fa-solid fa-bell"></i>';
    document.body.appendChild(btn);

    const NOTES = { C: 261.63, D: 293.66, E: 329.63, F: 349.23, G: 392.0 };
    const TUNE = [
      ['E', 1], ['E', 1], ['E', 2], ['E', 1], ['E', 1], ['E', 2],
      ['E', 1], ['G', 1], ['C', 1.5], ['D', 0.5], ['E', 4],
      ['F', 1], ['F', 1], ['F', 1.5], ['F', 0.5], ['F', 1], ['E', 1], ['E', 1], ['E', 0.5], ['E', 0.5],
      ['E', 1], ['D', 1], ['D', 1], ['E', 1], ['D', 2], ['G', 2]
    ];
    const BEAT = 60 / 132;

    let ctx = null;
    let master = null;
    let loopTimer = null;

    function bell(freq, t, dur) {
      [[1, 0.6, 1.1], [2.76, 0.25, 0.5], [5.4, 0.12, 0.3]].forEach(([mult, gain, len]) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq * 2 * mult;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(gain, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, 0.5) * len + 0.35);
        o.connect(g);
        g.connect(master);
        o.start(t);
        o.stop(t + Math.max(dur, 0.5) * len + 0.5);
      });
    }

    function playLoop() {
      if (!ctx) return;
      let t = ctx.currentTime + 0.1;
      TUNE.forEach(([n, beats]) => {
        bell(NOTES[n], t, beats * BEAT);
        t += beats * BEAT;
      });
      loopTimer = setTimeout(playLoop, (t - ctx.currentTime + 0.8) * 1000);
    }

    function start() {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.16;
      master.connect(ctx.destination);
      btn.classList.add('playing');
      btn.setAttribute('aria-pressed', 'true');
      btn.setAttribute('aria-label', 'Pause Jingle Bells');
      btn.title = 'Pause Jingle Bells';
      playLoop();
    }

    function stop() {
      clearTimeout(loopTimer);
      loopTimer = null;
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
      btn.classList.remove('playing');
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', 'Play Jingle Bells');
      btn.title = 'Play Jingle Bells';
    }

    btn.addEventListener('click', () => (ctx ? stop() : start()));
  }

  /* ------------------------------------------------------------------
     8. Celebrations hooked onto existing UI (no changes to app.js needed)
     ------------------------------------------------------------------ */
  function watchBecomesVisible(el, handler) {
    if (!el) return;
    let wasVisible = !el.classList.contains('hidden');
    new MutationObserver(() => {
      const nowVisible = !el.classList.contains('hidden');
      if (nowVisible && !wasVisible) handler(el);
      wasVisible = nowVisible;
    }).observe(el, { attributes: true, attributeFilter: ['class'] });
  }

  function initCelebrations() {
    // Room created
    watchBecomesVisible($('#modal-room-success'), celebrate);

    // Wishlist marked complete (only when the person just clicked the button)
    let lastCompleteClick = 0;
    const completeBtn = $('#btn-complete-wishlist');
    if (completeBtn) completeBtn.addEventListener('click', () => (lastCompleteClick = Date.now()));
    watchBecomesVisible($('#wishlist-complete-badge'), el => {
      if (Date.now() - lastCompleteClick > 4000) return;
      const r = el.getBoundingClientRect();
      confetti({ x: r.left + r.width / 2, y: r.top, count: 80, power: 0.9 });
    });
  }

  /* ------------------------------------------------------------------
     9. Tab title + favicon + footer
     ------------------------------------------------------------------ */
  function initMeta() {
    const original = document.title;
    document.addEventListener('visibilitychange', () => {
      document.title = document.hidden ? '🎅 Santa misses you! Come back…' : original;
    });

    if (!$('link[rel~="icon"]')) {
      const link = document.createElement('link');
      link.rel = 'icon';
      link.href =
        'data:image/svg+xml,' +
        encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🎁</text></svg>");
      document.head.appendChild(link);
    }

    const meta = $('.footer-meta');
    if (meta) {
      const p = document.createElement('p');
      p.className = 'footer-nice';
      p.textContent = '🎅 Santa checked his list twice — you are on the Nice List!';
      meta.appendChild(p);
    }
  }

  /* ------------------------------------------------------------------
     Init
     ------------------------------------------------------------------ */
  function init() {
    setSvgVars();
    sizeCanvas();
    window.addEventListener('resize', sizeCanvas);
    initNavDecor();
    initSparkleTrail();
    initHeroExtras();
    initAdvent();
    initJingle();
    initCelebrations();
    initMeta();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();