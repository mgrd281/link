/**
 * D3 items 5, 9 (and 5's sign-in line): the final words in German, English and Arabic, as data.
 * Same shape as dspec/code/d3-home/words.mjs: dotted key -> [de, en, ar] or { de, en, ar }; `null` removes the key.
 * One part per builder's commit; `apply-words.mjs <messages dir> <part>` writes it and may run again after another merge.
 */
export const PARTS = {
  // ── P2: the claim form (home, /templates, examples) ─────────────────────────────────────────────────────────────
  claim: {
    "marketing.claim.free": ["Diese Adresse ist frei.", "This address is available.", "هذا العنوان متاح."],
    "marketing.claim.taken": ["Diese Adresse ist vergeben. Probier eine andere.", "This address is taken. Try another one.", "هذا العنوان مستخدم. جرّب عنوانًا آخر."],
    "marketing.claim.reserved": ["Diese Adresse ist reserviert. Probier eine andere.", "This address is reserved. Try another one.", "هذا العنوان محجوز. جرّب عنوانًا آخر."],
    "marketing.claim.going": ["Weiter zur Registrierung …", "Taking you to sign-up…", "ننتقل إلى إنشاء الحساب…"],
    // It judged the address ("sieht gut aus") without having asked, and overflowed with 30 characters at 320 px.
    "marketing.claim.ok": null,
    // The field reads CREATOR_DOMAIN (lib/page-url.ts), like sign-up and the dashboard.
    "marketing.claim.prefix": null,
  },

  // ── P2: sign-up ─────────────────────────────────────────────────────────────────────────────────────────────────
  signup: {
    "auth.fields.addressFree": ["Frei", "Available", "متاح"],
    "auth.fields.addressReserved": ["Für dich reserviert", "Reserved for you", "محجوز لك"],
    // Only the claimed line read it; the address and its state are two things now.
    "auth.fields.usernameReserved": null,
    // DRAFT for the lawyer (counted by the launch guard, `UNMARKED_PROMISES`): agree to the AGB, be told of the privacy policy.
    "auth.signup.terms": [
      "Mit der Registrierung stimmst du unseren <terms>AGB</terms> zu. Wie wir deine Daten verarbeiten, steht in der <privacy>Datenschutzerklärung</privacy>.",
      "By signing up you agree to our <terms>terms</terms>. The <privacy>privacy policy</privacy> explains how we process your data.",
      "بإنشاء الحساب فإنك توافق على <terms>الشروط</terms>. وتوضّح <privacy>سياسة الخصوصية</privacy> كيف نعالج بياناتك.",
    ],
  },

  // ── P3: the contact form ────────────────────────────────────────────────────────────────────────────────────────
  contact: {
    "sitePages.contact.leadForm": [
      "Eine Frage zu deinem Konto, ein Fehler oder eine Idee: Schreib uns hier oder per E-Mail.",
      "A question about your account, a bug or an idea: write to us here or by email.",
      "سؤال عن حسابك، أو خطأ، أو فكرة: راسلنا من هنا أو بالبريد الإلكتروني.",
    ],
    "sitePages.contact.form": { de: { title: "Nachricht schreiben" }, en: { title: "Write a message" }, ar: { title: "اكتب رسالة" } },
    "sitePages.contact.email.titleBeside": ["Lieber per E-Mail?", "Prefer email?", "تفضّل البريد الإلكتروني؟"],
    contact: {
      de: {
        form: {
          name: "Dein Name (freiwillig)",
          email: "Deine E-Mail-Adresse",
          message: "Deine Nachricht",
          limit: "Limit erreicht",
          privacy: "Deine Nachricht geht als E-Mail an uns; auf der Website speichern wir sie nicht. Wie wir mit deinen Daten umgehen, steht in der <policy>Datenschutzerklärung</policy>.",
          submit: "Nachricht senden",
        },
        errors: {
          email: "Bitte gib eine gültige E-Mail-Adresse an.",
          message: "Bitte schreib mindestens {min} Zeichen.",
          server: "Das hat nicht geklappt. Versuch es gleich noch einmal, oder schreib uns an <email></email>.",
          tooMany: "Von hier kamen gerade viele Nachrichten. Versuch es später noch einmal, oder schreib uns an <email></email>.",
          unavailable: "Das Formular nimmt gerade nichts an. Schreib uns bitte an <email></email>.",
        },
        done: { title: "Deine Nachricht ist gesendet", body: "Unsere Antwort geht an <email></email>.", another: "Noch eine Nachricht" },
      },
      en: {
        form: {
          name: "Your name (optional)",
          email: "Your email address",
          message: "Your message",
          limit: "Limit reached",
          privacy: "Your message reaches us as an email; the website does not store it. The <policy>privacy policy</policy> explains how we handle your data.",
          submit: "Send message",
        },
        errors: {
          email: "Please enter a valid email address.",
          message: "Please write at least {min} characters.",
          server: "That didn’t work. Try again in a moment, or write to us at <email></email>.",
          tooMany: "Many messages just came from here. Try again later, or write to us at <email></email>.",
          unavailable: "The form isn’t taking messages right now. Please write to us at <email></email>.",
        },
        done: { title: "Your message is sent", body: "Our answer will go to <email></email>.", another: "Another message" },
      },
      ar: {
        form: {
          name: "اسمك (اختياري)",
          email: "بريدك الإلكتروني",
          message: "رسالتك",
          limit: "بلغت الحد الأقصى",
          privacy: "تصلنا رسالتك بالبريد الإلكتروني، ولا نحفظها على الموقع. وتوضّح <policy>سياسة الخصوصية</policy> كيف نتعامل مع بياناتك.",
          submit: "إرسال الرسالة",
        },
        errors: {
          email: "يُرجى إدخال بريد إلكتروني صالح.",
          message: "يُرجى كتابة <bdi>{min}</bdi> أحرف على الأقل.",
          server: "لم ينجح ذلك. حاول مرة أخرى بعد قليل، أو راسلنا على <email></email>.",
          tooMany: "وصلت للتو رسائل كثيرة من هنا. حاول مرة أخرى لاحقًا، أو راسلنا على <email></email>.",
          unavailable: "لا يستقبل النموذج رسائل حاليًا. يُرجى مراسلتنا على <email></email>.",
        },
        done: { title: "أُرسلت رسالتك", body: "سنرسل ردّنا إلى <email></email>.", another: "رسالة أخرى" },
      },
    },
    // The e-mail to Linkyo is always written in German; en and ar exist because the three files hold the same keys.
    "email.contact": {
      de: { subject: "Nachricht über das Kontaktformular ({reference})", name: "Name: {name}", noName: "nicht angegeben", email: "E-Mail: {email}", languages: { de: "Sprache der Seite: Deutsch", en: "Sprache der Seite: Englisch", ar: "Sprache der Seite: Arabisch" }, reply: "Eine Antwort auf diese E-Mail geht an die Absenderadresse oben." },
      en: { subject: "Message from the contact form ({reference})", name: "Name: {name}", noName: "not given", email: "Email: {email}", languages: { de: "Page language: German", en: "Page language: English", ar: "Page language: Arabic" }, reply: "A reply to this email goes to the sender’s address above." },
      ar: { subject: "رسالة من نموذج التواصل ({reference})", name: "الاسم: {name}", noName: "غير مذكور", email: "البريد الإلكتروني: {email}", languages: { de: "لغة الصفحة: الألمانية", en: "لغة الصفحة: الإنجليزية", ar: "لغة الصفحة: العربية" }, reply: "الرد على هذه الرسالة يصل إلى عنوان المرسل المذكور أعلاه." },
    },
  },

  // ── P4: help as the one place of the answers (after d3-home's "questions" part) ─────────────────────────────────
  help: {
    "sitePages.help.more.lead": ["Schreib uns, was dir fehlt.", "Tell us what is missing.", "اكتب لنا ما لم تجده."],
    "sitePages.help.more.faq": null,
    "sitePages.help.meta.description": [
      "Antworten zu Linkyo: registrieren, Kosten, Blöcke, Vorlagen, Portfolio, Design, Statistik ohne Cookies, Seitenadresse, Teilen, Datenschutz und Konto löschen.",
      "Answers about Linkyo: signing up, costs, blocks, templates, portfolios, design, cookie-free stats, your page address, sharing, privacy and deleting your account.",
      "إجابات عن Linkyo: التسجيل، والتكلفة، والكتل، والقوالب، ومعرض الأعمال، والتصميم، والإحصاءات بلا ملفات تعريف ارتباط، ورابط الصفحة، والمشاركة، والخصوصية، وحذف الحساب.",
    ],
    // Its answers are the home page's and /preise's own (`asks` in features/help/articles.ts), so it has no body.
    "help.articles.kosten": {
      de: { title: "Was Linkyo kostet", summary: "Deine Seite ist kostenlos, mit allen Vorlagen, Links und Abschnitten.", body: [] },
      en: { title: "What Linkyo costs", summary: "Your page is free, with every template, link and section.", body: [] },
      ar: { title: "كم يكلّف <bdi>Linkyo</bdi>", summary: "صفحتك مجانية، بكل القوالب والروابط والأقسام.", body: [] },
    },
    "help.articles.app": {
      de: {
        title: "Linkyo auf dem Handy",
        summary: "Linkyo läuft im Browser. Du kannst dein Dashboard als App auf den Home-Bildschirm legen.",
        body: [
          "Öffne in den Einstellungen „Linkyo als App“. Dort steht, wie es auf deinem Gerät geht; manche Browser installieren Linkyo direkt, auf dem iPhone geht es über „Teilen“ und „Zum Home-Bildschirm“.",
          "Es ist dasselbe Dashboard wie im Browser: Was du änderst, siehst du in beiden. Deine Besucher brauchen keine App.",
          "Eine eigene iPhone-App ist geplant.",
        ],
      },
      en: {
        title: "Linkyo on your phone",
        summary: "Linkyo runs in the browser. You can put your dashboard on the Home Screen as an app.",
        body: [
          "Open “Linkyo as an app” in Settings. It shows how it works on your device; some browsers install Linkyo right away, on an iPhone you use “Share” and “Add to Home Screen”.",
          "It is the same dashboard as in the browser: what you change shows in both. Your visitors need no app.",
          "An iPhone app of its own is planned.",
        ],
      },
      ar: {
        title: "<bdi>Linkyo</bdi> على هاتفك",
        summary: "يعمل <bdi>Linkyo</bdi> في المتصفح. ويمكنك إضافة لوحة التحكم إلى الشاشة الرئيسية كتطبيق.",
        body: [
          "افتح «<bdi>Linkyo</bdi> كتطبيق» في الإعدادات. ستجد هناك الطريقة على جهازك؛ فبعض المتصفحات تثبّت <bdi>Linkyo</bdi> مباشرة، وعلى <bdi>iPhone</bdi> تستخدم «مشاركة» ثم «إضافة إلى الشاشة الرئيسية».",
          "إنها لوحة التحكم نفسها التي في المتصفح، وكل ما تغيّره يظهر في الاثنتين. ولا يحتاج زوارك إلى أي تطبيق.",
          "تطبيق خاص لأجهزة <bdi>iPhone</bdi> مخطط له.",
        ],
      },
    },
  },
};
