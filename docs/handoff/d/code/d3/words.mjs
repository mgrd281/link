/**
 * D3: the final words in German, English and Arabic, as data. One part per package; `apply-words.mjs <messages dir> <part>`
 * writes it into the three files and may run again after another merge.
 * A dotted key -> [de, en, ar], or { de, en, ar } for a whole branch; `null` removes the key.
 */
export const PARTS = {
  // Package K: the claim form, sign-up. `auth.signup.terms` is a draft for the lawyer (counted by the launch guard).
  "accounts": {
    "marketing.claim.free": [
      "Diese Adresse ist frei.",
      "This address is available.",
      "هذا العنوان متاح."
    ],
    "marketing.claim.taken": [
      "Diese Adresse ist vergeben. Probier eine andere.",
      "This address is taken. Try another one.",
      "هذا العنوان مستخدم. جرّب عنوانًا آخر."
    ],
    "marketing.claim.reserved": [
      "Diese Adresse ist reserviert. Probier eine andere.",
      "This address is reserved. Try another one.",
      "هذا العنوان محجوز. جرّب عنوانًا آخر."
    ],
    "marketing.claim.going": [
      "Weiter zur Registrierung …",
      "Taking you to sign-up…",
      "ننتقل إلى إنشاء الحساب…"
    ],
    "marketing.claim.ok": null,
    "marketing.claim.prefix": null,
    "auth.fields.addressFree": [
      "Frei",
      "Available",
      "متاح"
    ],
    "auth.fields.addressReserved": [
      "Für dich reserviert",
      "Reserved for you",
      "محجوز لك"
    ],
    "auth.fields.usernameReserved": null,
    "auth.signup.terms": [
      "Mit der Registrierung stimmst du unseren <terms>AGB</terms> zu. Wie wir deine Daten verarbeiten, steht in der <privacy>Datenschutzerklärung</privacy>.",
      "By signing up you agree to our <terms>terms</terms>. The <privacy>privacy policy</privacy> explains how we process your data.",
      "بإنشاء الحساب فإنك توافق على <terms>الشروط</terms>. وتوضّح <privacy>سياسة الخصوصية</privacy> كيف نعالج بياناتك."
    ]
  },

  // Package G: the three promises (one wording, one order), and words nothing reads any more.
  "trust": {
    "marketing.trust.items": {
      "de": {
        "free": {
          "title": "Dauerhaft kostenlos",
          "short": "Dauerhaft kostenlos",
          "body": "Vorlagen, Links und Statistik kosten nichts. Es gibt keine Testphase, die abläuft."
        },
        "privacy": {
          "title": "Ohne Cookies, ohne Tracker",
          "short": "Ohne Tracker",
          "body": "Deine Seite lädt von sich aus nichts von anderen Anbietern; ein YouTube-Video spielt erst nach einem Tipp."
        },
        "data": {
          "title": "Deine Daten in Frankfurt",
          "short": "Daten in Frankfurt",
          "body": "Konten, Seiten und hochgeladene Bilder speichern wir bei Supabase in Frankfurt am Main."
        }
      },
      "en": {
        "free": {
          "title": "Free for good",
          "short": "Free for good",
          "body": "Templates, links and stats cost nothing. There is no trial that runs out."
        },
        "privacy": {
          "title": "No cookies, no trackers",
          "short": "No trackers",
          "body": "Your page loads nothing from other providers on its own; a YouTube video plays only after a tap."
        },
        "data": {
          "title": "Your data in Frankfurt",
          "short": "Data in Frankfurt",
          "body": "We store accounts, pages and uploaded pictures at Supabase in Frankfurt, Germany."
        }
      },
      "ar": {
        "free": {
          "title": "مجاني دائمًا",
          "short": "مجاني دائمًا",
          "body": "القوالب والروابط والإحصاءات لا تكلّف شيئًا، ولا توجد فترة تجريبية تنتهي."
        },
        "privacy": {
          "title": "بلا ملفات تعريف ارتباط ولا أدوات تتبّع",
          "short": "بلا أدوات تتبّع",
          "body": "لا تحمّل صفحتك من تلقاء نفسها شيئًا من مزوّدين آخرين، ولا يُشغَّل فيديو <bdi>YouTube</bdi> إلا بعد نقرة."
        },
        "data": {
          "title": "بياناتك في فرانكفورت",
          "short": "بياناتك في فرانكفورت",
          "body": "نحفظ الحسابات والصفحات والصور المرفوعة لدى <bdi>Supabase</bdi> في فرانكفورت بألمانيا."
        }
      }
    },
    "marketing.real.trustFree": [
      "Vorlagen und Links kosten nichts. Es gibt keine Testphase, die abläuft.",
      "Templates and links cost nothing. There is no trial that runs out.",
      "القوالب والروابط لا تكلّف شيئًا، ولا توجد فترة تجريبية تنتهي."
    ],
    "marketing.hero.pills": null,
    "marketing.analytics.title": [
      "Statistik für deine Seite",
      "Stats for your page",
      "إحصاءات صفحتك"
    ],
    "marketing.analytics.lead": [
      "Sieh, welche Links funktionieren und woher deine Besucher kommen.",
      "See which links work and where your visitors come from.",
      "اعرف أي الروابط تنجح ومن أين يأتي زوارك."
    ],
    "marketing.analytics.points": {
      "de": [
        "Die Zählung speichert nichts auf den Geräten deiner Besucher",
        "Keine Werbe-Pixel auf deiner Seite",
        "Die Zahlen liegen in Frankfurt"
      ],
      "en": [
        "Counting stores nothing on your visitors’ devices",
        "No ad pixels on your page",
        "The numbers are stored in Frankfurt"
      ],
      "ar": [
        "لا يحفظ العدّ شيئًا على أجهزة زوارك",
        "بلا بكسلات إعلانية على صفحتك",
        "الأرقام محفوظة في فرانكفورت"
      ]
    },
    "marketing.footer.made": [
      "Gemacht in Deutschland · Daten in Frankfurt",
      "Made in Germany · Data in Frankfurt",
      "صُنع في ألمانيا · البيانات في فرانكفورت"
    ],
    "marketing.final.lead": [
      "Wähl deine Adresse und starte mit einer Vorlage, die zu dem passt, was du machst.",
      "Choose your address and start with a template that fits what you do.",
      "اختر عنوانك وابدأ بقالب يناسب ما تقدّمه."
    ],
    "marketing.try.ctaHint": [
      "Kostenlos · dein Entwurf kommt mit",
      "Free · your draft comes along",
      "مجانًا · ومسودتك تأتي معك"
    ],
    "sitePages.about.values.items.hosting.title": [
      "Daten in Frankfurt",
      "Data in Frankfurt",
      "البيانات في فرانكفورت"
    ],
    "marketing.proof": null,
    "marketing.story": null,
    "marketing.final.soon": null,
    "marketing.footer.legal": null,
    "marketing.footer.imprint": null,
    "marketing.footer.privacy": null,
    "marketing.footer.terms": null
  },

  // Package P: the home page's prices, /preise and the five questions.
  "prices": {
    "marketing.pricing.lead": [
      "Deine Seite kostet nichts, und eine Kreditkarte brauchst du nicht.",
      "Your page costs nothing, and you don’t need a credit card.",
      "صفحتك لا تكلّف شيئًا، ولا تحتاج إلى بطاقة ائتمان."
    ],
    "marketing.pricing.free.lines.statistics": [
      "Statistik: Aufrufe, Klicks und Herkunft",
      "Stats: views, clicks and sources",
      "إحصاءات: المشاهدات والنقرات والمصادر"
    ],
    "marketing.pricing.when.launch": [
      "Kommt später",
      "Coming later",
      "يأتي لاحقًا"
    ],
    "marketing.pricing.later": [
      "Später kommen Pro mit KI-Entwürfen für {price} im Monat und der Seitenservice, bei dem wir deine Seite gestalten, ab {start}{vat, select, standard19 { (inkl. MwSt.)} other {}}.",
      "Coming later: Pro with AI drafts for {price} a month, and the page service, where we design your page for you, from {start}{vat, select, standard19 { (incl. VAT)} other {}}.",
      "ويأتي لاحقًا <bdi>Pro</bdi> بمسودات الذكاء الاصطناعي مقابل <bdi>{price}</bdi> شهريًا، وخدمة الصفحة التي نصمّم فيها صفحتك بدلًا منك ابتداءً من <bdi>{start}</bdi>{vat, select, standard19 { (شامل ضريبة القيمة المضافة)} other {}}."
    ],
    "marketing.pricing.all": [
      "Alle Preise ansehen",
      "See all prices",
      "شاهد كل الأسعار"
    ],
    "marketing.pricing.billing.items.when.a": [
      "Ein Datum steht noch nicht fest. Im Moment kann man bei Linkyo nichts kaufen, und alles, was es gibt, ist kostenlos. Pro wird {price} im Monat kosten{vat, select, standard19 {, inklusive Mehrwertsteuer} other {}}.",
      "There is no date yet. Right now nothing is for sale on Linkyo, and everything you can use today is free. Pro will cost {price} a month{vat, select, standard19 {, VAT included} other {}}.",
      "لم يتحدّد موعد بعد. لا يُباع حاليًا شيء على <bdi>Linkyo</bdi>، وكل ما هو متاح مجاني. وسيكلّف <bdi>Pro</bdi> <bdi>{price}</bdi> شهريًا{vat, select, standard19 { شاملًا ضريبة القيمة المضافة} other {}}."
    ],
    "marketing.pricing.billing.items.service.aOff": [
      "Start wird {start} kosten, Premium {premium}, jeweils einmalig{vat, select, standard19 { und inklusive Mehrwertsteuer} other {}}, ohne Abo. Noch kann man ihn nicht buchen.",
      "Start will cost {start} and Premium {premium}, each one-off{vat, select, standard19 { and VAT included} other {}}, no subscription. It cannot be booked yet.",
      "ستكلّف <bdi>Start</bdi> مبلغ <bdi>{start}</bdi> و<bdi>Premium</bdi> مبلغ <bdi>{premium}</bdi>، دفعة واحدة{vat, select, standard19 { شاملة ضريبة القيمة المضافة} other {}}، بلا اشتراك. ولا يمكن طلبها بعد."
    ],
    "sitePages.pricing": {
      "de": {
        "meta": {
          "title": "Preise · Linkyo",
          "description": "Was Linkyo kostet: Deine Seite ist kostenlos, mit allen Vorlagen und ohne Kreditkarte. Dazu Pro und der Seitenservice im Vergleich und Antworten zum Kündigen."
        },
        "eyebrow": "Preise",
        "title": "Was Linkyo kostet.",
        "lead": "Deine Seite ist kostenlos. Pro und den Seitenservice gibt es noch nicht zu kaufen; hier steht, was sie kosten werden.",
        "leadPaid": "Deine Seite ist kostenlos. Pro zahlst du monatlich, den Seitenservice einmalig.",
        "compare": {
          "title": "Free und Pro im Vergleich",
          "caption": "Was in Free und Pro enthalten ist",
          "feature": "Leistung",
          "price": "Preis",
          "included": "Enthalten",
          "excluded": "Nicht enthalten",
          "month": "{price} im Monat",
          "plannedLink": "Was noch geplant ist",
          "once": "{count, plural, one {# Entwurf, einmalig} other {# Entwürfe, einmalig}}"
        },
        "service": {
          "title": "Seitenservice: Wir gestalten deine Seite",
          "lead": "Einmalig bezahlt, ohne Abo. Dafür brauchst du ein kostenloses Konto: Dort landet die fertige Seite."
        }
      },
      "en": {
        "meta": {
          "title": "Pricing · Linkyo",
          "description": "What Linkyo costs: your page is free, with every template and no credit card. Plus Pro and the page service compared, and answers about cancelling."
        },
        "eyebrow": "Pricing",
        "title": "What Linkyo costs.",
        "lead": "Your page is free. Pro and the page service cannot be bought yet; here is what they will cost.",
        "leadPaid": "Your page is free. You pay for Pro monthly and for the page service once.",
        "compare": {
          "title": "Free and Pro side by side",
          "caption": "What Free and Pro include",
          "feature": "Feature",
          "price": "Price",
          "included": "Included",
          "excluded": "Not included",
          "month": "{price} a month",
          "plannedLink": "What is still planned",
          "once": "{count, plural, one {# draft, once} other {# drafts, once}}"
        },
        "service": {
          "title": "Page service: we design your page",
          "lead": "Paid once, no subscription. You need a free account for it: that is where the finished page lands."
        }
      },
      "ar": {
        "meta": {
          "title": "الأسعار · Linkyo",
          "description": "كم يكلّف Linkyo: صفحتك مجانية بكل القوالب وبلا بطاقة ائتمان. ومعها مقارنة Pro وخدمة الصفحة وإجابات عن الإلغاء."
        },
        "eyebrow": "الأسعار",
        "title": "كم يكلّف Linkyo.",
        "lead": "صفحتك مجانية. ولا يمكن شراء <bdi>Pro</bdi> وخدمة الصفحة بعد، وهنا ما ستكلّفانه.",
        "leadPaid": "صفحتك مجانية. تدفع ثمن <bdi>Pro</bdi> شهريًا، وثمن خدمة الصفحة مرة واحدة.",
        "compare": {
          "title": "مقارنة بين <bdi>Free</bdi> و<bdi>Pro</bdi>",
          "caption": "ما تشمله خطتا <bdi>Free</bdi> و<bdi>Pro</bdi>",
          "feature": "الميزة",
          "price": "السعر",
          "included": "مشمول",
          "excluded": "غير مشمول",
          "month": "<bdi>{price}</bdi> شهريًا",
          "plannedLink": "ما هو مخطط له",
          "once": "{count, plural, one {مسودة واحدة لمرة واحدة} two {مسودتان لمرة واحدة} few {<bdi>#</bdi> مسودات لمرة واحدة} many {<bdi>#</bdi> مسودة لمرة واحدة} other {<bdi>#</bdi> مسودة لمرة واحدة}}"
        },
        "service": {
          "title": "خدمة الصفحة: نصمّم صفحتك بدلًا منك",
          "lead": "تدفع مرة واحدة بلا اشتراك. وتحتاج إلى حساب مجاني، ففيه تجد صفحتك الجاهزة."
        }
      }
    },
    "marketing.faq.items": {
      "de": {
        "free": {
          "q": "Ist Linkyo wirklich kostenlos?",
          "a": "Ja. Alle Vorlagen, Links, Abschnitte und die Statistik kosten nichts. Zum Registrieren reicht deine E-Mail-Adresse, ohne Zahlungsdaten. Pro kommt später, mit KI-Entwürfen für {price} im Monat."
        },
        "move": {
          "q": "Ich habe schon eine Link-Seite. Fange ich von vorn an?",
          "a": "Nein. Füg beim Einrichten die Adresse deiner bisherigen Seite ein. Von Beacons, bio.link, lnk.bio und Carrd übernehmen wir deine Profile und Links, wenn die Seite das Auslesen erlaubt. Linktree erlaubt es nicht: Dort kopierst du deine Links und fügst sie auf einmal ein."
        },
        "own": {
          "q": "Kann ich eigene Fotos, Farben und Schriften nutzen?",
          "a": "Ja, eigene Fotos und Farben; Schriften wählst du aus unseren Schriftpaaren. Starte mit einer Vorlage und ändere danach Farben, Schriften und Buttons. Linkyo passt die Farbtöne an, damit Text lesbar bleibt."
        },
        "banner": {
          "q": "Zeigt meine Seite ein Cookie-Banner?",
          "a": "Nein. Creator-Seiten setzen keine Cookies und laden keine Tracker, deshalb zeigen sie kein Cookie-Banner. Seiten mit Videos zeigen eine schmale Leiste zu externen Inhalten; ein YouTube-Video lädt erst, wenn jemand darauf tippt."
        },
        "data": {
          "q": "Wo liegen meine Daten?",
          "a": "Konten, Seiten und Bilder liegen bei Supabase in Frankfurt am Main. Die Datenschutzerklärung beschreibt, wer Daten für uns verarbeitet."
        }
      },
      "en": {
        "free": {
          "q": "Is Linkyo really free?",
          "a": "Yes. All templates, links, sections and the stats cost nothing. Your email address is enough to sign up, no payment details. Pro comes later, with AI drafts for {price} a month."
        },
        "move": {
          "q": "I already have a link page. Do I start over?",
          "a": "No. While setting up, paste the address of your current page. From Beacons, bio.link, lnk.bio and Carrd we take over your profiles and links if the page allows reading it. Linktree doesn’t allow it: copy your links there and paste them all at once."
        },
        "own": {
          "q": "Can I use my own photos, colors and fonts?",
          "a": "Yes, your own photos and colors; fonts you pick from our font pairings. Start from a template, then change colors, fonts and buttons. Linkyo adjusts the shades so that text stays readable."
        },
        "banner": {
          "q": "Does my page show a cookie banner?",
          "a": "No. Creator pages set no cookies and load no trackers, so they show no cookie banner. Pages with videos show a slim bar about external content; a YouTube video loads only once someone taps it."
        },
        "data": {
          "q": "Where is my data stored?",
          "a": "Accounts, pages and pictures are stored at Supabase in Frankfurt, Germany. The privacy policy describes who processes data for us."
        }
      },
      "ar": {
        "free": {
          "q": "هل <bdi>Linkyo</bdi> مجاني فعلًا؟",
          "a": "نعم. كل القوالب والروابط والأقسام والإحصاءات لا تكلّف شيئًا. ويكفي بريدك الإلكتروني للتسجيل، بلا بيانات دفع. ويأتي <bdi>Pro</bdi> لاحقًا، ومعه مسودات بالذكاء الاصطناعي مقابل <bdi>{price}</bdi> شهريًا."
        },
        "move": {
          "q": "لديّ صفحة روابط بالفعل. هل أبدأ من الصفر؟",
          "a": "لا. الصق عنوان صفحتك الحالية أثناء الإعداد. ننقل حساباتك وروابطك من <bdi>Beacons</bdi> و<bdi>bio.link</bdi> و<bdi>lnk.bio</bdi> و<bdi>Carrd</bdi> إن كانت الصفحة تسمح بقراءتها. أما <bdi>Linktree</bdi> فلا يسمح بذلك: انسخ روابطك منه والصقها دفعة واحدة."
        },
        "own": {
          "q": "هل يمكنني استخدام صوري وألواني وخطوطي؟",
          "a": "نعم، صورك وألوانك؛ أما الخطوط فتختارها من أزواج الخطوط لدينا. ابدأ بقالب ثم غيّر الألوان والخطوط والأزرار. ويضبط <bdi>Linkyo</bdi> درجات الألوان حتى يبقى النص مقروءًا."
        },
        "banner": {
          "q": "هل تعرض صفحتي لافتة ملفات تعريف الارتباط؟",
          "a": "لا. صفحات المبدعين لا تضع ملفات تعريف ارتباط ولا تحمّل أدوات تتبع، ولذلك لا تعرض لافتة ملفات تعريف الارتباط. وتعرض الصفحات التي فيها فيديوهات شريطًا رفيعًا عن المحتوى الخارجي، ولا يُحمَّل فيديو <bdi>YouTube</bdi> إلا بعد أن ينقر عليه أحد."
        },
        "data": {
          "q": "أين تُحفظ بياناتي؟",
          "a": "تُحفظ الحسابات والصفحات والصور لدى <bdi>Supabase</bdi> في فرانكفورت بألمانيا. وتصف سياسة الخصوصية من يعالج البيانات لصالحنا."
        }
      }
    },
    "marketing.real.faqFree": [
      "Ja. Alle Vorlagen, Links und Abschnitte kosten nichts. Zum Registrieren reicht deine E-Mail-Adresse, ohne Zahlungsdaten. Eine Statistik ohne Cookies ist geplant.",
      "Yes. All templates, links and sections cost nothing. Your email address is enough to sign up, no payment details. Cookie-free stats are planned.",
      "نعم. كل القوالب والروابط والأقسام لا تكلّف شيئًا. ويكفي بريدك الإلكتروني للتسجيل، بلا بيانات دفع. والإحصاءات بلا ملفات تعريف ارتباط مخطط لها."
    ]
  },

  // Package V: the closing card of /templates.
  "gallery": {
    "examples.ctaTitle": [
      "Noch unentschieden?",
      "Can’t decide?",
      "لم تحسم أمرك بعد؟"
    ],
    "examples.ctaLead": [
      "Registrier dich kostenlos und sag uns, was du machst. Wir schlagen dir ein Design vor; wechseln kannst du jederzeit.",
      "Sign up for free and tell us what you do. We’ll suggest a design; you can switch at any time.",
      "سجّل مجانًا وأخبرنا بما تقدّمه، فنقترح عليك تصميمًا يمكنك تغييره في أي وقت."
    ]
  },

  // Package R: the menu's line under "Preise".
  "frame": {
    "marketing.nav.hints.pricing": [
      "Was kostenlos ist und was etwas kostet",
      "What is free and what costs money",
      "ما هو مجاني وما له سعر"
    ]
  },

  // Package B: the home section (only with bookings live) and the list "Geplant" on /funktionen.
  "bookings": {
    "marketing.bookings": {
      "de": {
        "title": "Buchungen direkt über deine Seite",
        "free": "In Free enthalten",
        "cta": "Beispiel ausprobieren",
        "note": "Nur ein Beispiel: Es wird nichts gebucht und nichts gesendet.",
        "more": "Alles zur Terminbuchung"
      },
      "en": {
        "title": "Bookings right on your page",
        "free": "Included in Free",
        "cta": "Try an example",
        "note": "Only an example: nothing is booked and nothing is sent.",
        "more": "Everything about appointment booking"
      },
      "ar": {
        "title": "الحجوزات مباشرة عبر صفحتك",
        "free": "مشمولة في الخطة المجانية",
        "cta": "جرّب مثالًا",
        "note": "مجرد مثال: لا يُحجز شيء ولا يُرسل شيء.",
        "more": "كل شيء عن حجز المواعيد"
      }
    },
    "sitePages.features.later": {
      "de": {
        "title": "Geplant",
        "lead": "Das gibt es noch nicht. Ein Datum nennen wir erst, wenn etwas fertig ist.",
        "pro": "Teil von Pro"
      },
      "en": {
        "title": "Planned",
        "lead": "This is not there yet. We name a date only once something is finished.",
        "pro": "Part of Pro"
      },
      "ar": {
        "title": "مخطط له",
        "lead": "هذا غير متاح بعد. ولا نعلن موعدًا إلا عندما يكتمل الشيء.",
        "pro": "ضمن <bdi>Pro</bdi>"
      }
    }
  },

  // Package H: two articles; the questions themselves stay in `marketing.*` and are shown there too.
  "help": {
    "sitePages.help.more.lead": [
      "Schreib uns, was dir fehlt.",
      "Tell us what is missing.",
      "اكتب لنا ما لم تجده."
    ],
    "sitePages.help.more.faq": null,
    "sitePages.help.meta.description": [
      "Antworten zu Linkyo: registrieren, Kosten, Blöcke, Vorlagen, Portfolio, Design, Statistik ohne Cookies, Seitenadresse, Teilen, Datenschutz und Konto löschen.",
      "Answers about Linkyo: signing up, costs, blocks, templates, portfolios, design, cookie-free stats, your page address, sharing, privacy and deleting your account.",
      "إجابات عن Linkyo: التسجيل، والتكلفة، والكتل، والقوالب، ومعرض الأعمال، والتصميم، والإحصاءات بلا ملفات تعريف ارتباط، ورابط الصفحة، والمشاركة، والخصوصية، وحذف الحساب."
    ],
    "help.articles.kosten": {
      "de": {
        "title": "Was Linkyo kostet",
        "summary": "Deine Seite ist kostenlos, mit allen Vorlagen, Links und Abschnitten.",
        "body": []
      },
      "en": {
        "title": "What Linkyo costs",
        "summary": "Your page is free, with every template, link and section.",
        "body": []
      },
      "ar": {
        "title": "كم يكلّف <bdi>Linkyo</bdi>",
        "summary": "صفحتك مجانية، بكل القوالب والروابط والأقسام.",
        "body": []
      }
    },
    "help.articles.app": {
      "de": {
        "title": "Linkyo auf dem Handy",
        "summary": "Linkyo läuft im Browser. Du kannst dein Dashboard als App auf den Home-Bildschirm legen.",
        "body": [
          "Öffne in den Einstellungen „Linkyo als App“. Dort steht, wie es auf deinem Gerät geht; manche Browser installieren Linkyo direkt, auf dem iPhone geht es über „Teilen“ und „Zum Home-Bildschirm“.",
          "Es ist dasselbe Dashboard wie im Browser: Was du änderst, siehst du in beiden. Deine Besucher brauchen keine App.",
          "Eine eigene iPhone-App ist geplant."
        ]
      },
      "en": {
        "title": "Linkyo on your phone",
        "summary": "Linkyo runs in the browser. You can put your dashboard on the Home Screen as an app.",
        "body": [
          "Open “Linkyo as an app” in Settings. It shows how it works on your device; some browsers install Linkyo right away, on an iPhone you use “Share” and “Add to Home Screen”.",
          "It is the same dashboard as in the browser: what you change shows in both. Your visitors need no app.",
          "A separate iPhone app is planned."
        ]
      },
      "ar": {
        "title": "<bdi>Linkyo</bdi> على هاتفك",
        "summary": "يعمل <bdi>Linkyo</bdi> في المتصفح. ويمكنك إضافة لوحة التحكم إلى الشاشة الرئيسية كتطبيق.",
        "body": [
          "افتح «<bdi>Linkyo</bdi> كتطبيق» في الإعدادات. ستجد هناك الطريقة على جهازك؛ فبعض المتصفحات تثبّت <bdi>Linkyo</bdi> مباشرة، وعلى <bdi>iPhone</bdi> تستخدم «مشاركة» ثم «إضافة إلى الشاشة الرئيسية».",
          "إنها لوحة التحكم نفسها التي في المتصفح، وكل ما تغيّره يظهر في الاثنتين. ولا يحتاج زوارك إلى أي تطبيق.",
          "تطبيق خاص لأجهزة <bdi>iPhone</bdi> مخطط له."
        ]
      }
    }
  },

  // Package C: the contact form.
  "contact": {
    "sitePages.contact.leadForm": [
      "Eine Frage zu deinem Konto, ein Fehler oder eine Idee: Schreib uns hier oder per E-Mail.",
      "A question about your account, a bug or an idea: write to us here or by email.",
      "سؤال عن حسابك، أو خطأ، أو فكرة: راسلنا من هنا أو بالبريد الإلكتروني."
    ],
    "sitePages.contact.form": {
      "de": {
        "title": "Nachricht schreiben"
      },
      "en": {
        "title": "Write a message"
      },
      "ar": {
        "title": "اكتب رسالة"
      }
    },
    "sitePages.contact.email.titleBeside": [
      "Lieber per E-Mail?",
      "Prefer email?",
      "تفضّل البريد الإلكتروني؟"
    ],
    "contact": {
      "de": {
        "form": {
          "name": "Dein Name (freiwillig)",
          "email": "Deine E-Mail-Adresse",
          "message": "Deine Nachricht",
          "limit": "Limit erreicht",
          "privacy": "Deine Nachricht geht als E-Mail an uns; auf der Website speichern wir sie nicht. Wie wir mit deinen Daten umgehen, steht in der <policy>Datenschutzerklärung</policy>.",
          "submit": "Nachricht senden"
        },
        "errors": {
          "email": "Bitte gib eine gültige E-Mail-Adresse an.",
          "message": "Bitte schreib mindestens {min} Zeichen.",
          "server": "Das hat nicht geklappt. Versuch es gleich noch einmal, oder schreib uns an <email></email>.",
          "tooMany": "Von hier kamen gerade viele Nachrichten. Versuch es später noch einmal, oder schreib uns an <email></email>.",
          "unavailable": "Das Formular nimmt gerade nichts an. Schreib uns bitte an <email></email>."
        },
        "done": {
          "title": "Deine Nachricht ist gesendet",
          "body": "Unsere Antwort geht an <email></email>.",
          "another": "Noch eine Nachricht"
        }
      },
      "en": {
        "form": {
          "name": "Your name (optional)",
          "email": "Your email address",
          "message": "Your message",
          "limit": "Limit reached",
          "privacy": "Your message reaches us as an email; the website does not store it. The <policy>privacy policy</policy> explains how we handle your data.",
          "submit": "Send message"
        },
        "errors": {
          "email": "Please enter a valid email address.",
          "message": "Please write at least {min} characters.",
          "server": "That didn’t work. Try again in a moment, or write to us at <email></email>.",
          "tooMany": "Many messages just came from here. Try again later, or write to us at <email></email>.",
          "unavailable": "The form isn’t taking messages right now. Please write to us at <email></email>."
        },
        "done": {
          "title": "Your message is sent",
          "body": "Our answer will go to <email></email>.",
          "another": "Another message"
        }
      },
      "ar": {
        "form": {
          "name": "اسمك (اختياري)",
          "email": "بريدك الإلكتروني",
          "message": "رسالتك",
          "limit": "بلغت الحد الأقصى",
          "privacy": "تصلنا رسالتك بالبريد الإلكتروني، ولا نحفظها على الموقع. وتوضّح <policy>سياسة الخصوصية</policy> كيف نتعامل مع بياناتك.",
          "submit": "إرسال الرسالة"
        },
        "errors": {
          "email": "يُرجى إدخال بريد إلكتروني صالح.",
          "message": "يُرجى كتابة <bdi>{min}</bdi> أحرف على الأقل.",
          "server": "لم ينجح ذلك. حاول مرة أخرى بعد قليل، أو راسلنا على <email></email>.",
          "tooMany": "وصلت للتو رسائل كثيرة من هنا. حاول مرة أخرى لاحقًا، أو راسلنا على <email></email>.",
          "unavailable": "لا يستقبل النموذج رسائل حاليًا. يُرجى مراسلتنا على <email></email>."
        },
        "done": {
          "title": "أُرسلت رسالتك",
          "body": "سنرسل ردّنا إلى <email></email>.",
          "another": "رسالة أخرى"
        }
      }
    },
    "email.contact": {
      "de": {
        "subject": "Nachricht über das Kontaktformular ({reference})",
        "name": "Name: {name}",
        "noName": "nicht angegeben",
        "email": "E-Mail: {email}",
        "languages": {
          "de": "Sprache der Seite: Deutsch",
          "en": "Sprache der Seite: Englisch",
          "ar": "Sprache der Seite: Arabisch"
        },
        "reply": "Eine Antwort auf diese E-Mail geht an die Absenderadresse oben."
      },
      "en": {
        "subject": "Message from the contact form ({reference})",
        "name": "Name: {name}",
        "noName": "not given",
        "email": "Email: {email}",
        "languages": {
          "de": "Page language: German",
          "en": "Page language: English",
          "ar": "Page language: Arabic"
        },
        "reply": "A reply to this email goes to the sender’s address above."
      },
      "ar": {
        "subject": "رسالة من نموذج التواصل ({reference})",
        "name": "الاسم: {name}",
        "noName": "غير مذكور",
        "email": "البريد الإلكتروني: {email}",
        "languages": {
          "de": "لغة الصفحة: الألمانية",
          "en": "لغة الصفحة: الإنجليزية",
          "ar": "لغة الصفحة: العربية"
        },
        "reply": "الرد على هذه الرسالة يصل إلى عنوان المرسل المذكور أعلاه."
      }
    }
  },
};

/** Words that go in only with the owner's yes. */
export const AFTER = {
  // Only after a yes to question 1.
  "after-people": {
    "marketing.hero.deck.exampleTag": [
      "Beispiel",
      "Example",
      "مثال"
    ],
    "marketing.hero.deck.exampleNote": [
      "Beispielseiten: Die Personen darauf sind erfunden.",
      "Example pages: the people on them are fictional.",
      "صفحات أمثلة: الأشخاص فيها خياليون."
    ],
    "marketing.hero.deck.auto": [
      "Die Seite vorn scrollt von selbst nach unten, dann kommt die nächste: alle {seconds} Sekunden, einmal durch alle {count}, bis du selbst eine Seite wählst.",
      "The page in front scrolls down by itself, then the next one comes: every {seconds} seconds, once through all {count}, until you choose a page.",
      "الصفحة الأمامية تنزل من تلقاء نفسها ثم تأتي التالية: كل {seconds, plural, few {<bdi>#</bdi> ثوانٍ} many {<bdi>#</bdi> ثانية} other {<bdi>#</bdi> ثانية}}، مرة واحدة على كل الصفحات وعددها <bdi>{count}</bdi>، حتى تختار صفحة بنفسك."
    ],
    "marketing.hero.deck.conceptTag": null,
    "marketing.hero.deck.conceptNote": null
  },

  // Only after a yes to question 3: the short line stands alone then.
  "after-short": {
    "marketing.trust.items.privacy.short": [
      "Ohne Cookies",
      "No cookies",
      "بلا ملفات تعريف ارتباط"
    ]
  },
};
