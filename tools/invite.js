/* =====================================================================
   Kashier Financial Ops — invite email (Access page)
   When someone is added to the Access list (or their access changes and
   the box is ticked), the person who pressed Save sends them an email
   from their own Gmail: their role, their tools and the portal link.
   No server and no secret: it uses the same Google sign-in as the rest of
   the portal, with one extra permission (gmail.compose) asked the first time.
   ===================================================================== */
(function () {
  'use strict';
  var SCOPE = 'https://www.googleapis.com/auth/gmail.compose';   // covers sending; the NBE tool uses it for drafts too
  var SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

  var ROLE_AR = { Admin: 'أدمن', Editor: 'محرر', Viewer: 'مشاهد' };
  var ROLE_HELP = {
    Admin: ['تفتح كل الأدوات وتشتغل فيها.', 'You can open and work in every tool.'],
    Editor: ['تفتح الأدوات اللي تحت وتشتغل فيها، وكل اللي تعمله بيتسجل باسمك.', 'You can open and work in the tools below; everything you do is recorded under your name.'],
    Viewer: ['تشوف أرقام وسجلات الأدوات اللي تحت بس، من غير ما تشتغل فيها.', 'You can see the figures and records of the tools below, without working in them.']
  };

  /* UTF-8 text → base64 (and base64url for the Gmail API) */
  function b64(s) {
    var bytes = new TextEncoder().encode(s), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  var b64url = function (s) { return b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  var wrap = function (s) { return s.replace(/.{1,76}/g, '$&\r\n'); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var clean = function (s) { return String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim(); };   // no header injection

  /**
   * o: { to, name, role, tools: [tool names], link, fromName, fromEmail, update, canAdd }
   * returns { subject, text, html, raw } — raw is the base64url MIME the Gmail API takes
   */
  function message(o) {
    var to = clean(o.to).toLowerCase();
    if (!/^[^@\s<>",;]+@[^@\s<>",;]+\.[a-z]{2,}$/i.test(to)) throw new Error('Bad recipient: ' + to);
    var role = ROLE_AR[o.role] ? o.role : 'Viewer';
    var who = clean(o.name) || to.split('@')[0];
    var from = clean(o.fromName) || clean(o.fromEmail);
    var tools = o.role === 'Admin' ? ['كل الأدوات · Every tool'] : (o.tools || []).map(clean).filter(Boolean);
    var help = ROLE_HELP[role];
    var subject = o.update ? 'Kashier Financial Ops · صلاحياتك اتغيّرت · Your access changed'
      : 'Kashier Financial Ops · دعوة للبوابة · You are invited';
    var ar = [
      'أهلاً ' + who + '،',
      '',
      o.update ? from + ' عدّل صلاحياتك على بوابة Kashier Financial Ops.' : from + ' ضافك على بوابة Kashier Financial Ops.',
      'الدور: ' + ROLE_AR[role] + ' (' + role + ')',
      'الدور ده: ' + help[0],
      'الأدوات: ' + tools.join('، '),
      o.canAdd ? 'وتقدر كمان تضيف أشخاص للبوابة.' : null,
      '',
      'للدخول:',
      '1. افتح اللينك: ' + o.link,
      '2. اضغط Sign in with Google.',
      '3. اختار الحساب ده: ' + to
    ];
    var en = [
      'Hi ' + who + ',',
      '',
      o.update ? from + ' changed your access to the Kashier Financial Ops portal.' : from + ' added you to the Kashier Financial Ops portal.',
      'Role: ' + role + ' — ' + help[1],
      'Tools: ' + tools.join(', '),
      o.canAdd ? 'You can also add people to the portal.' : null,
      '',
      'To sign in:',
      '1. Open ' + o.link,
      '2. Press Sign in with Google.',
      '3. Choose this account: ' + to
    ];
    var keep = function (l) { return l !== null; };
    ar = ar.filter(keep); en = en.filter(keep);
    var text = ar.join('\r\n') + '\r\n\r\n———\r\n\r\n' + en.join('\r\n') + '\r\n\r\n— ' + from + '\r\n';
    var para = function (lines, dir) {
      return '<div dir="' + dir + '" style="text-align:' + (dir === 'rtl' ? 'right' : 'left') + '">' + lines.map(function (l) {
        if (l === '') return '<br>';
        var h = esc(l).replace(esc(o.link), '<a href="' + esc(o.link) + '">' + esc(o.link) + '</a>');
        return '<div>' + h + '</div>';
      }).join('') + '</div>';
    };
    var html = '<!DOCTYPE html><html><body>' + para(ar, 'rtl') + '<hr>' + para(en, 'ltr') + '<p>— ' + esc(from) + '</p></body></html>';
    var bnd = 'kfo_' + Math.random().toString(36).slice(2);
    var mime = [
      'To: ' + to,
      'Subject: =?UTF-8?B?' + b64(subject) + '?=',
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="' + bnd + '"',
      '',
      '--' + bnd,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      wrap(b64(text)),
      '--' + bnd,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      wrap(b64(html)),
      '--' + bnd + '--',
      ''
    ].join('\r\n');
    return { subject: subject, text: text, html: html, raw: b64url(mime) };
  }

  /** sends with the signed-in person's Google token; resolves with Gmail's message id */
  function send(token, raw) {
    return fetch(SEND_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: raw }) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.ok) return j.id || '';
          var msg = (j.error && j.error.message) || ('HTTP ' + r.status);
          var e = new Error(r.status === 401 ? 'Google sign-in expired (401).'
            : r.status === 403 ? 'Gmail refused (403): ' + msg + ' — the Gmail permission may be missing from the consent screen or was not ticked.'
            : 'Gmail: ' + msg);
          e.status = r.status; throw e;
        });
      });
  }

  window.KInvite = { SCOPE: SCOPE, message: message, send: send };
})();
