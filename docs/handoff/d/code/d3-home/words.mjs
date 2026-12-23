/**
 * D3 items 1-4 and 6-8: the final words in German, English and Arabic, as data.
 * Each entry: dotted key -> [de, en, ar]. `null` as the whole entry removes the key in all three files.
 * `part` says which builder's commit carries it (see the contract, "Who owns which file"); `apply-words.mjs` writes them.
 * , <later> and {values} follow the code base's rules: rendered with t.rich, read as plain text with t.markup.
 */
export const PARTS = {
  // ── Part "trust" (step 0): the three promises, one wording, one order (free, privacy, data) ────────────────────────
  trust: {
    "marketing.trust.items": {
      de: {
        free: { title: "Dauerhaft kostenlos", short: "Dauerhaft kostenlos", body: "Vorlagen, Links und Statistik kosten nichts. Es gibt keine Testphase, die abläuft." },
        privacy: { title: "Ohne Cookies, ohne Tracker", short: "Ohne Cookies", body: "Deine Seite lädt von sich aus nichts von anderen Anbietern; ein YouTube-Video spielt erst nach einem Tipp." },
        data: { title: "Deine Daten in Frankfurt", short: "Daten in Frankfurt", body: "Konten, Seiten und hochgeladene Bilder speichern wir bei Supabase in Frankfurt am Main." },
      },
      en: {
        free: { title: "Free for good", short: "Free for good", body: "Templates, links and stats cost nothing. There is no trial that runs out." },
        privacy: { title: "No cookies, no trackers", short: "No cookies", body: "Your page loads nothing from other providers on its own; a YouTube video plays only after a tap." },
        data: { title: "Your data in Frankfurt", short: "Data in Frankfurt", body: "We store accounts, pages and uploaded pictures at Supabase in Frankfurt, Germany." },
      },
      ar: {
        free: { title: "مجاني دائمًا", short: "مجاني دائمًا", body: "القوالب والروابط والإحصاءات لا تكلّف شيئًا، ولا توجد فترة تجريبية تنتهي." },
        privacy: { title: "بلا ملفات تعريف ارتباط ولا أدوات تتبّع", short: "بلا ملفات تعريف ارتباط", body: "لا تحمّل صفحتك من تلقاء نفسها شيئًا من مزوّدين آخرين، ولا يُشغَّل فيديو <bdi>YouTube</bdi> إلا بعد نقرة." },
        data: { title: "بياناتك في فرانكفورت", short: "بياناتك في فرانكفورت", body: "نحفظ الحسابات والصفحات والصور المرفوعة لدى <bdi>Supabase</bdi> في فرانكفورت بألمانيا." },
      },
    },
    "marketing.real.trustFree": ["Vorlagen und Links kosten nichts. Es gibt keine Testphase, die abläuft.", "Templates and links cost nothing. There is no trial that runs out.", "القوالب والروابط لا تكلّف شيئًا، ولا توجد فترة تجريبية تنتهي."],
    // "Termine" reads as appointments, which nobody can book yet (bookings off): the block holds shows.
    "marketing.hero.lead": ["Musik, Videos, Shows und Shop auf einer Seite. In fünf Minuten fertig.", "Music, videos, shows and a shop on one page. Ready in five minutes.", "موسيقاك وفيديوهاتك وحفلاتك ومتجرك في صفحة واحدة، جاهزة خلال خمس دقائق."],
    // The pills read trust.items.*.short now.
    "marketing.hero.pills": null,
    "marketing.analytics.title": ["Statistik für deine Seite", "Stats for your page", "إحصاءات صفحتك"],
    "marketing.analytics.lead": ["Sieh, welche Links funktionieren und woher deine Besucher kommen.", "See which links work and where your visitors come from.", "اعرف أي الروابط تنجح ومن أين يأتي زوارك."],
    "marketing.analytics.points": {
      de: ["Auf den Geräten deiner Besucher speichert die Zählung nichts", "Keine Werbe-Pixel auf deiner Seite", "Die Zahlen liegen in Frankfurt"],
      en: ["The counting stores nothing on your visitors’ devices", "No ad pixels on your page", "The numbers are stored in Frankfurt"],
      ar: ["لا يحفظ العدّ شيئًا على أجهزة زوارك", "بلا بكسلات إعلانية على صفحتك", "الأرقام محفوظة في فرانكفورت"],
    },
    "marketing.footer.made": ["Gemacht in Deutschland · Daten in Frankfurt", "Made in Germany · Data in Frankfurt", "صُنع في ألمانيا · البيانات في فرانكفورت"],
    "marketing.final.lead": ["Wähl deine Adresse und starte mit einer Vorlage, die zu dem passt, was du machst.", "Choose your address and start with a template that fits what you do.", "اختر عنوانك وابدأ بقالب يناسب ما تقدّمه."],
    "marketing.try.ctaHint": ["Kostenlos · dein Entwurf kommt mit", "Free · your draft comes along", "مجانًا · ومسودتك تأتي معك"],
    "sitePages.about.values.items.hosting.title": ["Daten in Frankfurt", "Data in Frankfurt", "البيانات في فرانكفورت"],
    // Words nothing reads: `t(…)` was searched by namespace (hero.kicker looks unused but is the link preview's first line: keep).
    "marketing.proof": null,
    "marketing.story": null,
    "marketing.final.soon": null,
    "marketing.footer.legal": null,
    "marketing.footer.imprint": null,
    "marketing.footer.privacy": null,
    "marketing.footer.terms": null,
  },

  // ── Part "pricing" (lane A): the home summary and /preise ──────────────────────────────────────────────────────────
  pricing: {
    "marketing.pricing.lead": ["Deine Seite kostet nichts, und eine Kreditkarte brauchst du nicht.", "Your page costs nothing, and you don’t need a credit card.", "صفحتك لا تكلّف شيئًا، ولا تحتاج إلى بطاقة ائتمان."],
    "marketing.pricing.free.lines.statistics": ["Statistik: Aufrufe, Klicks und Herkunft", "Stats: views, clicks and sources", "إحصاءات: المشاهدات والنقرات والمصادر"],
    "marketing.pricing.when.launch": ["Kommt später", "Coming later", "يأتي لاحقًا"],
    "marketing.pricing.later": [
      "Später kommen Pro mit KI-Entwürfen für {price} im Monat und der Seitenservice, bei dem wir deine Seite gestalten, ab {start}{vat, select, standard19 { (inkl. MwSt.)} other {}}.",
      "Coming later: Pro with AI drafts for {price} a month, and the page service, where we design your page for you, from {start}{vat, select, standard19 { (incl. VAT)} other {}}.",
      "ويأتي لاحقًا <bdi>Pro</bdi> بمسودات الذكاء الاصطناعي مقابل <bdi>{price}</bdi> شهريًا، وخدمة الصفحة التي نصمّم فيها صفحتك بدلًا منك ابتداءً من <bdi>{start}</bdi>{vat, select, standard19 { (شامل ضريبة القيمة المضافة)} other {}}.",
    ],
    "marketing.pricing.all": ["Alle Preise ansehen", "See all prices", "شاهد كل الأسعار"],
    "marketing.pricing.billing.items.when.a": [
      "Ein Datum steht noch nicht fest. Im Moment kann man bei Linkyo nichts kaufen, und alles, was es gibt, ist kostenlos. Pro wird {price} im Monat kosten{vat, select, standard19 {, inklusive Mehrwertsteuer} other {}}.",
      "There is no date yet. Right now nothing can be bought on Linkyo, and everything there is is free. Pro will cost {price} a month{vat, select, standard19 {, VAT included} other {}}.",
      "لم يتحدّد موعد بعد. لا يُباع حاليًا شيء على <bdi>Linkyo</bdi>، وكل ما هو متاح مجاني. وسيكلّف <bdi>Pro</bdi> <bdi>{price}</bdi> شهريًا{vat, select, standard19 { شاملًا ضريبة القيمة المضافة} other {}}.",
    ],
    "marketing.pricing.billing.items.service.aOff": [
      "Start wird {start} kosten, Premium {premium}, jeweils einmalig{vat, select, standard19 { und inklusive Mehrwertsteuer} other {}}, ohne Abo. Noch kann man ihn nicht buchen.",
      "Start will cost {start} and Premium {premium}, each one-off{vat, select, standard19 { and VAT included} other {}}, no subscription. It cannot be booked yet.",
      "ستكلّف <bdi>Start</bdi> مبلغ <bdi>{start}</bdi> و<bdi>Premium</bdi> مبلغ <bdi>{premium}</bdi>، دفعة واحدة{vat, select, standard19 { شاملة ضريبة القيمة المضافة} other {}}، بلا اشتراك. ولا يمكن طلبها بعد.",
    ],
    "sitePages.pricing": {
      de: {
        meta: {
          title: "Preise · Linkyo",
          description: "Was Linkyo kostet: Deine Seite ist kostenlos, mit allen Vorlagen und ohne Kreditkarte. Dazu Pro und der Seitenservice im Vergleich und Antworten zum Kündigen.",
        },
        eyebrow: "Preise",
        title: "Was Linkyo kostet.",
        lead: "Deine Seite ist kostenlos. Pro und den Seitenservice gibt es noch nicht zu kaufen; hier steht, was sie kosten werden.",
        leadPaid: "Deine Seite ist kostenlos. Pro zahlst du monatlich, den Seitenservice einmalig.",
        compare: {
          title: "Free und Pro im Vergleich",
          caption: "Was in Free und Pro enthalten ist",
          feature: "Leistung",
          price: "Preis",
          included: "Enthalten",
          excluded: "Nicht enthalten",
          month: "{price} im Monat",
          plannedLink: "Was noch geplant ist",
        },
        service: { title: "Seitenservice: Wir gestalten deine Seite", lead: "Einmalig bezahlt, ohne Abo. Dein kostenloses Konto brauchst du dafür auch." },
      },
      en: {
        meta: {
          title: "Pricing · Linkyo",
          description: "What Linkyo costs: your page is free, with every template and no credit card. Plus Pro and the page service compared, and answers about cancelling.",
        },
        eyebrow: "Pricing",
        title: "What Linkyo costs.",
        lead: "Your page is free. Pro and the page service cannot be bought yet; here is what they will cost.",
        leadPaid: "Your page is free. You pay for Pro monthly and for the page service once.",
        compare: {
          title: "Free and Pro side by side",
          caption: "What Free and Pro include",
          feature: "Feature",
          price: "Price",
          included: "Included",
          excluded: "Not included",
          month: "{price} a month",
          plannedLink: "What is still planned",
        },
        service: { title: "Page service: we design your page", lead: "Paid once, no subscription. You need your free account for it too." },
      },
      ar: {
        meta: {
          title: "الأسعار · Linkyo",
          description: "كم يكلّف Linkyo: صفحتك مجانية بكل القوالب وبلا بطاقة ائتمان. ومعها مقارنة Pro وخدمة الصفحة وإجابات عن الإلغاء.",
        },
        eyebrow: "الأسعار",
        title: "كم يكلّف Linkyo.",
        lead: "صفحتك مجانية. ولا يمكن شراء <bdi>Pro</bdi> وخدمة الصفحة بعد، وهنا ما ستكلّفانه.",
        leadPaid: "صفحتك مجانية. تدفع ثمن <bdi>Pro</bdi> شهريًا، وثمن خدمة الصفحة مرة واحدة.",
        compare: {
          title: "مقارنة بين <bdi>Free</bdi> و<bdi>Pro</bdi>",
          caption: "ما تشمله خطتا <bdi>Free</bdi> و<bdi>Pro</bdi>",
          feature: "الميزة",
          price: "السعر",
          included: "مشمول",
          excluded: "غير مشمول",
          month: "<bdi>{price}</bdi> شهريًا",
          plannedLink: "ما هو مخطط له",
        },
        service: { title: "خدمة الصفحة: نصمّم صفحتك بدلًا منك", lead: "تدفع مرة واحدة بلا اشتراك. وتحتاج إلى حسابك المجاني أيضًا." },
      },
    },
  },

  // ── Part "questions" (lane A): at most five questions, billing merged into the first ───────────────────────────────
  questions: {
    "marketing.faq.items": {
      de: {
        free: { q: "Ist Linkyo wirklich kostenlos?", a: "Ja. Alle Vorlagen, Links, Abschnitte und die Statistik kosten nichts. Zum Registrieren reicht deine E-Mail-Adresse, ohne Zahlungsdaten. Pro kommt später, mit KI-Entwürfen für {price} im Monat." },
        move: { q: "Ich habe schon eine Link-Seite. Fange ich von vorn an?", a: "Nein. Liegt sie bei Beacons, bio.link, lnk.bio oder Carrd, füg beim Einrichten ihre Adresse ein: Wir übernehmen deine Profile und Links, wenn die Seite das Auslesen erlaubt. Sonst fügst du mehrere Links auf einmal ein." },
        own: { q: "Kann ich eigene Fotos, Farben und Schriften nutzen?", a: "Ja, eigene Fotos und Farben; Schriften wählst du aus unseren Schriftpaaren. Starte mit einer Vorlage und ändere danach Farben, Schriften und Buttons. Linkyo passt die Farbtöne an, damit Text lesbar bleibt." },
        banner: { q: "Sehen meine Besucher ein Banner?", a: "Kein Cookie-Banner: Deine Seite setzt keine Cookies und lädt keine Tracker. Hat sie Videos, erscheint eine schmale Leiste zu externen Inhalten; ein YouTube-Video lädt erst, wenn jemand darauf tippt." },
        data: { q: "Wo liegen meine Daten?", a: "Konten, Seiten und Bilder liegen bei Supabase in Frankfurt am Main. Die Datenschutzerklärung beschreibt, wer Daten für uns verarbeitet." },
      },
      en: {
        free: { q: "Is Linkyo really free?", a: "Yes. All templates, links, sections and the stats cost nothing. Your email address is enough to sign up, no payment details. Pro comes later, with AI drafts for {price} a month." },
        move: { q: "I already have a link page. Do I start over?", a: "No. If it is on Beacons, bio.link, lnk.bio or Carrd, paste its address while you set up: we take over your profiles and links if the page allows reading it. Otherwise paste several links at once." },
        own: { q: "Can I use my own photos, colors and fonts?", a: "Yes, your own photos and colors; fonts you pick from our font pairings. Start from a template, then change colors, fonts and buttons. Linkyo adjusts the shades so that text stays readable." },
        banner: { q: "Do my visitors see a banner?", a: "No cookie banner: your page sets no cookies and loads no trackers. If it has videos, a slim bar about external content appears; a YouTube video loads only once someone taps it." },
        data: { q: "Where is my data stored?", a: "Accounts, pages and pictures are stored at Supabase in Frankfurt, Germany. The privacy policy describes who processes data for us." },
      },
      ar: {
        free: { q: "هل <bdi>Linkyo</bdi> مجاني فعلًا؟", a: "نعم. كل القوالب والروابط والأقسام والإحصاءات لا تكلّف شيئًا. ويكفي بريدك الإلكتروني للتسجيل، بلا بيانات دفع. ويأتي <bdi>Pro</bdi> لاحقًا، ومعه مسودات بالذكاء الاصطناعي مقابل <bdi>{price}</bdi> شهريًا." },
        move: { q: "لديّ صفحة روابط بالفعل. هل أبدأ من الصفر؟", a: "لا. إن كانت على <bdi>Beacons</bdi> أو <bdi>bio.link</bdi> أو <bdi>lnk.bio</bdi> أو <bdi>Carrd</bdi> فالصق عنوانها أثناء الإعداد، وننقل حساباتك وروابطك إن كانت الصفحة تسمح بقراءتها. وإلا فالصق عدة روابط دفعة واحدة." },
        own: { q: "هل يمكنني استخدام صوري وألواني وخطوطي؟", a: "نعم، صورك وألوانك؛ أما الخطوط فتختارها من أزواج الخطوط لدينا. ابدأ بقالب ثم غيّر الألوان والخطوط والأزرار. ويضبط <bdi>Linkyo</bdi> درجات الألوان حتى يبقى النص مقروءًا." },
        banner: { q: "هل يرى زوّاري لافتة؟", a: "لا توجد لافتة لملفات تعريف الارتباط: صفحتك لا تحفظ هذه الملفات ولا تحمّل أدوات تتبّع. وإن كان فيها فيديوهات ظهر شريط رفيع عن المحتوى الخارجي، ولا يُحمَّل فيديو <bdi>YouTube</bdi> إلا بعد أن ينقر عليه أحد." },
        data: { q: "أين تُحفظ بياناتي؟", a: "تُحفظ الحسابات والصفحات والصور لدى <bdi>Supabase</bdi> في فرانكفورت بألمانيا. وتصف سياسة الخصوصية من يعالج البيانات لصالحنا." },
      },
    },
    "marketing.real.faqFree": [
      "Ja. Alle Vorlagen, Links und Abschnitte kosten nichts. Zum Registrieren reicht deine E-Mail-Adresse, ohne Zahlungsdaten. Eine Statistik ohne Cookies ist geplant.",
      "Yes. All templates, links and sections cost nothing. Your email address is enough to sign up, no payment details. Cookie-free stats are planned.",
      "نعم. كل القوالب والروابط والأقسام لا تكلّف شيئًا. ويكفي بريدك الإلكتروني للتسجيل، بلا بيانات دفع. والإحصاءات بلا ملفات تعريف ارتباط مخطط لها.",
    ],
  },

  // ── Part "bookings" (lane D): the home section, only with siteState().bookings ─────────────────────────────────────
  bookings: {
    // The sentence, the two points and the picture's words are /funktionen's own (sitePages.features.groups.bookings.*).
    "marketing.bookings": {
      de: { title: "Buchungen direkt über deine Seite", free: "In Free enthalten", cta: "Beispiel ausprobieren", note: "Nur ein Beispiel: Es wird nichts gebucht und nichts gesendet.", more: "Alles zur Terminbuchung" },
      en: { title: "Bookings right on your page", free: "Included in Free", cta: "Try an example", note: "Only an example: nothing is booked and nothing is sent.", more: "Everything about appointment booking" },
      ar: { title: "الحجوزات مباشرة عبر صفحتك", free: "مشمولة في الخطة المجانية", cta: "جرّب مثالًا", note: "مجرد مثال: لا يُحجز شيء ولا يُرسل شيء.", more: "كل شيء عن حجز المواعيد" },
    },
  },

  // ── Part "frame" (lane C): header, menu, footer ────────────────────────────────────────────────────────────────────
  frame: {
    // True with payments off and on ("Pro kommt später" was wrong once Pro is sold).
    "marketing.nav.hints.pricing": ["Was kostenlos ist und was etwas kostet", "What is free and what costs money", "ما هو مجاني وما له سعر"],
  },

  // ── Part "gallery" (lane B): /templates closing card ───────────────────────────────────
  gallery: {
    "examples.ctaTitle": ["Noch unentschieden?", "Can’t decide?", "لم تحسم أمرك بعد؟"],
    "examples.ctaLead": [
      "Registrier dich kostenlos und sag uns, was du machst. Wir schlagen dir ein Design vor; wechseln kannst du jederzeit.",
      "Sign up for free and tell us what you do. We’ll suggest a design; you can switch at any time.",
      "سجّل مجانًا وأخبرنا بما تقدّمه، فنقترح عليك تصميمًا يمكنك تغييره في أي وقت.",
    ],
  },

  // ── Part "planned" (lane D): the one place that lists what is not there yet, /funktionen ──────────────────────
  planned: {
    "sitePages.features.later": {
      de: { title: "Geplant", lead: "Das gibt es noch nicht. Ein Datum nennen wir erst, wenn etwas fertig ist.", pro: "Teil von Pro" },
      en: { title: "Planned", lead: "This is not there yet. We name a date only once something is finished.", pro: "Part of Pro" },
      ar: { title: "مخطط له", lead: "هذا غير متاح بعد. ولا نعلن موعدًا إلا عندما يكتمل الشيء.", pro: "ضمن <bdi>Pro</bdi>" },
    },
  },
};

/**
 * Words that go in only with an owner's answer, by the question's id in the contract. apply-words.mjs writes them by
 * their full name ("after-q1"), never with "all".
 */
export const AFTER = {
  // Q1 yes: the hero shows invented people. {seconds} and {count} come from the deck, so the sentence never drifts again.
  "after-q1": {
    "marketing.hero.deck.exampleTag": ["Beispiel", "Example", "مثال"],
    "marketing.hero.deck.exampleNote": ["Beispielseiten: Die Personen darauf sind erfunden.", "Example pages: the people on them are fictional.", "صفحات أمثلة: الأشخاص فيها خياليون."],
    "marketing.hero.deck.auto": [
      "Die Seite vorn scrollt von selbst nach unten, dann kommt die nächste: alle {seconds} Sekunden, einmal durch alle {count}, bis du selbst eine Seite wählst.",
      "The page in front scrolls down by itself, then the next one comes: every {seconds} seconds, once through all {count}, until you choose a page.",
      "الصفحة الأمامية تنزل من تلقاء نفسها ثم تأتي التالية: كل {seconds, plural, few {<bdi>#</bdi> ثوانٍ} many {<bdi>#</bdi> ثانية} other {<bdi>#</bdi> ثانية}}، مرة واحدة على كل الصفحات وعددها <bdi>{count}</bdi>، حتى تختار صفحة بنفسك.",
    ],
    "marketing.hero.deck.conceptTag": null,
    "marketing.hero.deck.conceptNote": null,
  },
  // Q4, only if the owner asks for numbered steps after all (not recommended, ADR 0051).
  "after-steps": {
    "marketing.steps": {
      de: { title: "So geht’s in 3 Schritten", items: [
        { title: "Adresse sichern", body: "Such dir linkyo.app/deinname aus und bestätige deine E-Mail-Adresse." },
        { title: "Vorlage wählen", body: "Sag, was du machst, und nimm den Look, der zu dir passt." },
        { title: "Link in die Bio setzen", body: "Füg deine Links ein und setz deine Adresse in dein Profil." },
      ] },
      en: { title: "Three steps to your page", items: [
        { title: "Claim your address", body: "Pick linkyo.app/yourname and confirm your email address." },
        { title: "Choose a template", body: "Say what you do and take the look that suits you." },
        { title: "Put the link in your bio", body: "Add your links and put your address in your profile." },
      ] },
      ar: { title: "صفحتك في <bdi>3</bdi> خطوات", items: [
        { title: "احجز عنوانك", body: "اختر <bdi>linkyo.app/yourname</bdi> وأكّد بريدك الإلكتروني." },
        { title: "اختر قالبًا", body: "قل لنا ما تقدّمه، وخذ المظهر الذي يناسبك." },
        { title: "ضع الرابط في البايو", body: "أضف روابطك وضع عنوانك في ملفك الشخصي." },
      ] },
    },
  },
};
