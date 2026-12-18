// Reads tips from the chat of your own room on a cam site and passes them to
// the OST control room. Runs on Chaturbate, Stripchat, BongaCams, CAM4 and
// MyFreeCams (the content_scripts of the manifest).
//
// Safety:
//   - Only tip notices the site itself renders count, recognised by their
//     structure (classes, data attributes), never by text a viewer can type.
//   - Rows that were already there, and the chat history a site replays in the
//     first seconds, are skipped: an old tip never runs again.
//   - The control room only counts tips from the tab with your own room (your
//     room name under Settings -> Sites), and from one tab per site.
//
// The selectors follow the sites' pages as of December 2026. Sites change
// their pages: when a site's tips stop arriving, the panel shows "chat not
// found", and the Chaturbate Events API is the more reliable choice there.

(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  if (!api?.runtime?.sendMessage || window.top !== window) return;

  const WARM_UP_MS = 4000;
  const REPORT_MS = 5000;
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const firstNumber = (value) => {
    const match = /(\d[\d.,\s]*)/.exec(value ?? '');
    return match ? Number(match[1].replace(/[.,\s]/g, '')) : NaN;
  };
  const firstSegment = () => decodeURIComponent(location.pathname.split('/').filter(Boolean)[0] ?? '');
  /** The room in the address, also after a language or /u/: /anna, /nl/anna, /u/anna, /nl/u/anna. */
  const roomSegment = () => {
    let parts = location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts.length > 1 && /^[a-z]{2}(-[a-z]{2})?$/i.test(parts[0])) parts = parts.slice(1);
    if (parts.length > 1 && parts[0].toLowerCase() === 'u') parts = parts.slice(1);
    return parts[0] ?? '';
  };

  // Every site: which host, which room this tab shows, whether this is the
  // broadcaster's own page, where the chat is and how a tip notice looks.
  const SITES = [
    {
      site: 'chaturbate',
      host: /(^|\.)chaturbate\.(com|eu|global)$/,
      room() {
        const parts = location.pathname.split('/').filter(Boolean);
        return parts[0] === 'b' ? parts[1] ?? '' : parts[0] ?? '';
      },
      broadcast: () => location.pathname.startsWith('/b/'),
      chat: '[data-testid="chat-message"], .msg-list-fvm',
      tips: '[data-testid="room-notice"], [data-testid="tip-menu-tip-notice"]',
      parse(el) {
        const row = el.closest('[data-testid="chat-message"], .TipMenuNotice-wrapper');
        if (!row || el.closest('[data-testid="chat-message-text"]')) return null;
        const menu = el.matches('[data-testid="tip-menu-tip-notice"]');
        const body = menu
          ? el.querySelector('[data-testid="tip-details"]') ?? el
          : el.querySelector('[data-testid="room-notice-viewport"]') ?? el;
        const content = text(body).split(' -- ');
        const head = content[0];
        const note = content.slice(1).join(' -- ');
        const anonymous = /anonym/i.test(head);
        const nick = row.getAttribute('data-nick') ?? '';
        const user = menu ? text(el.querySelector('.user_tip_join_container__username')) || nick : nick;
        if (menu) {
          if (!/\btipped\b/i.test(head)) return null;
        } else if (!el.classList.contains('isTip')) {
          // Without the site's tip class, only a notice from the tipper themselves, starting with their name
          if (!user || anonymous || !head.startsWith(`${user} `) || !/\btipped\b/i.test(head)) return null;
        }
        const tokens = firstNumber(user && head.startsWith(user) ? head.slice(user.length) : head);
        const ts = row.getAttribute('data-ts');
        return { tokens, user: anonymous ? null : user, anonymous, message: note, id: ts ? `${ts}:${tokens}` : null }; // the same tip can show as a plain and a tip-menu notice
      },
    },
    {
      site: 'stripchat',
      host: /(^|\.)stripchat\.com$/,
      room: firstSegment,
      broadcast: () => false,
      chat: '.messages, .message-base, [data-message-id]',
      tips: '.message-base, [data-message-id]',
      parse(el) {
        const cls = String(el.className ?? '');
        if (!/\bm-bg-tip-v2\b|TipMessage/.test(cls) || /LovenseTipMessage|m-bg-default-v2|m-bg-goal|GoalUpdated|m-bg-action|ActionMessage/.test(cls)) return null;
        const amount = el.querySelector('[class*="amountHighlight"]') ?? el.querySelector('strong');
        let tokens = firstNumber(text(amount));
        if (!Number.isFinite(tokens)) tokens = firstNumber(/tipped\s+([0-9.,]+)\s*(?:tk|tokens?)/i.exec(text(el))?.[1]);
        const user = text(el.querySelector('.user-levels-username-text'));
        const anonymous = !user || /anonym/i.test(text(el).slice(0, 60));
        return {
          tokens,
          user: anonymous ? null : user,
          anonymous,
          message: text(el.querySelector('[class*="commentBody"]')),
          id: el.getAttribute('data-message-id') ?? el.closest('[data-message-id]')?.getAttribute('data-message-id') ?? null,
        };
      },
    },
    {
      site: 'bongacams',
      host: /(^|\.)bongacams\d*\.(com|net|org|dk)$/,
      room: firstSegment,
      broadcast: () => false,
      chat: '.chat_history, .js-chat_msg',
      tips: '.js-chat_msg.msg_tip_success',
      delay: 400, // the tip's note is added a moment later
      parse(el) {
        const system = el.querySelector('.system_area') ?? el;
        const match = /(?:tipped|подарила?)\s+(\d[\d\s.,]*)\s*(?:tokens?|токен)/i.exec(text(system));
        const tokens = match ? firstNumber(match[1]) : firstNumber(text(system));
        const name = el.querySelector('.mts_name');
        const user = name?.getAttribute('data-display-name') || text(name);
        const anonymous = !user || /anonym|аноним/i.test(user);
        const id = /\bjs-chat_msg_(\S+)/.exec(String(el.className))?.[1] ?? null;
        return {
          tokens,
          user: anonymous ? null : user,
          anonymous,
          message: text(el.querySelector('.message_area .msg, .system_area .msg_wrp .msg')),
          id,
        };
      },
    },
    {
      site: 'cam4',
      host: /(^|\.)cam4\.com$/,
      room() {
        const room = roomSegment();
        return /broadcast|^app$/i.test(room) ? '' : room;
      },
      // /broadcast, /app/broadcasting, /webrtcBroadcast, with or without a language
      broadcast: () => /(^|\/)(app\/)?(webrtc)?broadcast(ing)?(\/|$)/i.test(location.pathname),
      chat: '[class*="ChatMobileMessages__msgHolder"], [class*="ChatMessageTypes__msgPosition"]',
      tips: '[class*="ChatNotificationsTypes__goldNotifWrapper"], [class*="ChatNotificationsTypes__silverNotifWrapper"], [class*="ChatNotificationsTypes__notifWrapper"], [class*="newTippingMessage__container"]',
      parse(el) {
        // Viewers' messages are never inside a notification; "entered the room" has no amount
        if (el.closest('[class*="ChatMessageTypes__msgPosition"]')) return null;
        if (el.parentElement?.closest(this.tips)) return null; // the outermost wrapper only
        const amount = el.querySelector('[class*="amountOfTokens"]');
        if (!amount) return null;
        const strongs = [...el.querySelectorAll('strong')];
        const first = text(strongs[0]);
        const anonymous = !first || /anonym/i.test(first) || strongs[0]?.contains(amount);
        return { tokens: firstNumber(text(amount)), user: anonymous ? null : first, anonymous, message: '', id: null };
      },
    },
    {
      site: 'myfreecams',
      host: /(^|\.)myfreecams\.com$/,
      room() {
        if (location.pathname.startsWith('/modelweb')) return '';
        return decodeURIComponent(location.hash.replace(/^#/, '').split(/[/?&]/)[0] ?? '');
      },
      broadcast: () => location.pathname.startsWith('/modelweb'),
      chat: '#chat_contents, .chat_container',
      tips: '.chat_container',
      parse(el, room) {
        // Tips are system messages: user id 0, or a message span of the chat_system kind
        const systemSpan = [...el.querySelectorAll('span')].find((span) => /(^|\s)(\w+_)?chat_system(\s|$)/.test(span.className));
        if (el.getAttribute('data-user_id') !== '0' && !systemSpan) return null;
        const match = /^(\w+) has tipped (\w+) (\d+) tokens?(?:: '([\s\S]*)')?\.?$/.exec(text(systemSpan ?? el));
        if (!match) return null;
        if (room && match[2].toLowerCase() !== room.toLowerCase()) return null;
        const stamp = el.getAttribute('data-stamp_displayed');
        return { tokens: Number(match[3]), user: match[1], anonymous: false, message: match[4] ?? '', id: stamp ? `${stamp}:${match[1]}:${match[3]}` : null };
      },
    },
  ];

  const config = SITES.find((s) => s.host.test(location.hostname));
  if (!config) return;

  const seen = new WeakSet();
  let reading = false;
  let chatSince = 0; // when the chat appeared (history replays right after)
  let lastPath = '';

  const report = () => ({
    site: config.site, room: config.room(), broadcast: config.broadcast(),
    chat: Boolean(document.querySelector(config.chat)), path: location.pathname.slice(0, 80),
  });

  // The control room adds this script to tabs that were open before it started.
  // When the script also runs from the manifest, or after the extension was
  // reloaded, the newest copy reads and the older ones stop.
  const instance = Math.random().toString(36).slice(2);
  document.documentElement.dataset.ostReader = instance;
  const current = () => document.documentElement.dataset.ostReader === instance;
  const stops = [];

  async function send(message) {
    try {
      return await api.runtime.sendMessage(message);
    } catch {
      return null; // the control room is closed
    }
  }

  // ---- A small sign in the page while this tab feeds the control room
  let badge;
  function showBadge(state) {
    if (!badge) {
      badge = document.createElement('div');
      badge.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:2147483647;padding:4px 9px;border-radius:999px;font:600 12px/1.4 system-ui,sans-serif;color:#fff;pointer-events:none;box-shadow:0 1px 4px #0006';
      document.documentElement.append(badge);
    }
    badge.hidden = !state;
    if (state === 'reading') {
      badge.textContent = 'OST · reading tips';
      badge.style.background = '#15803d';
    } else if (state === 'closed') {
      badge.textContent = 'OST · control room closed: tips are not passed on';
      badge.style.background = '#b91c1c';
    } else if (state === 'no-chat') {
      badge.textContent = 'OST · chat not found';
      badge.style.background = '#b45309';
    }
  }

  async function update() {
    if (!current()) {
      for (const stop of stops) stop();
      badge?.remove();
      return;
    }
    if (location.pathname + location.hash !== lastPath) {
      // Another room in the same tab (single-page sites): skip its history too
      lastPath = location.pathname + location.hash;
      chatSince = 0;
    }
    const status = report();
    if (status.chat && !chatSince) chatSince = Date.now();
    if (!status.chat) chatSince = 0;
    const answer = await send({ type: 'ost-page', report: status });
    const wasReading = reading;
    reading = answer?.reading === true;
    if (reading) showBadge(status.chat ? 'reading' : 'no-chat');
    else if (wasReading && !answer) showBadge('closed');
    else if (!answer && badge && !badge.hidden) showBadge('closed');
    else showBadge(null);
  }

  function handle(el) {
    if (seen.has(el) || !current()) return;
    seen.add(el);
    // Rows from before, and the history the site replays when the chat opens
    if (!chatSince || Date.now() - chatSince < WARM_UP_MS) return;
    const parse = () => {
      const tip = config.parse(el, config.room());
      if (!tip || !Number.isInteger(tip.tokens) || tip.tokens <= 0) return;
      send({ type: 'ost-tip', tip: { ...tip, site: config.site, room: config.room(), broadcast: config.broadcast() } });
    };
    if (config.delay) setTimeout(parse, config.delay);
    else parse();
  }

  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(config.tips)) handle(node);
    for (const el of node.querySelectorAll(config.tips)) handle(el);
  }

  // Everything already on the page is history
  for (const el of document.querySelectorAll(config.tips)) seen.add(el);
  const observer = new MutationObserver((mutations) => {
    if (!chatSince && document.querySelector(config.chat)) chatSince = Date.now();
    for (const mutation of mutations) for (const node of mutation.addedNodes) scan(node);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  update();
  const timer = setInterval(update, REPORT_MS);
  addEventListener('hashchange', update);
  stops.push(() => observer.disconnect(), () => clearInterval(timer), () => removeEventListener('hashchange', update));
})();
