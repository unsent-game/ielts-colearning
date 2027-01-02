/* Pure learning logic shared by the app and node tests. No DOM here. */
(function (root) {
  "use strict";
  var INTERVALS = [1, 3, 7, 14, 30];
  /* Fixed normal amount (the old 60 pace): no pace choice in the UI.
     Review capped at 15, quiz 10; backlog still shrinks new words. */
  var REVIEW_CAP = 15;
  var QUIZ_COUNT = 10;

  /* Study dates are Asia/Shanghai dates regardless of device timezone,
     so travelling / a mis-set phone clock cannot shift due reviews. */
  function todayStr(d) {
    d = d || new Date();
    try {
      var parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai",
        year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
      var get = function (t) { return parts.find(function (x) { return x.type === t; }).value; };
      return get("year") + "-" + get("month") + "-" + get("day");
    } catch (e) {
      var p = function (n) { return String(n).padStart(2, "0"); };
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
    }
  }
  function addDays(dateStr, days) {
    var p = String(dateStr).split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
    var pad = function (n) { return String(n).padStart(2, "0"); };
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  /* stage = index into INTERVALS for the NEXT gap. Correct -> advance, wrong -> tomorrow. */
  function reschedule(stage, correct, today) {
    today = today || todayStr();
    if (!correct) return { stage: 0, nextDate: addDays(today, 1), retired: false };
    /* A corrupt stage (negative, string, NaN) used to index INTERVALS out
       of bounds and yield a "NaN-NaN-NaN" nextDate that never came due. */
    var cur = Number(stage);
    cur = isFinite(cur) ? Math.min(INTERVALS.length, Math.max(0, Math.floor(cur))) : 0;
    var s = Math.min(cur + 1, INTERVALS.length);
    if (s >= INTERVALS.length) return { stage: s, nextDate: null, retired: true };
    return { stage: s, nextDate: addDays(today, INTERVALS[s]), retired: false };
  }
  /* Chinese IMEs produce full-width letters/punctuation (ｈｅｌｌｏ, don＇t),
     smart quotes and zero-width marks; a correctly typed answer used to be
     graded wrong for those alone. NFKC folds full-width to half-width
     (phonetic symbols like /iː/ and /ə/ are untouched), quotes/hyphens are
     typographic variants of space, but the apostrophe in don't stays
     significant. Guarded for very old Safari without String.normalize. */
  function foldWidth(s) {
    s = String(s == null ? "" : s);
    try { if (s.normalize) s = s.normalize("NFKC"); } catch (e) { /* keep raw */ }
    return s.replace(/[\u200b-\u200d\ufeff]/g, "");
  }
  /* An email typed/pasted with a Chinese IME carries full-width
     letters and ＠, the Chinese full stop 。 where the dot belongs,
     stray spaces and zero-width marks; it reads as a good address
     but failed the auth format check. Fold it to the plain address
     (register/login/forgot all share this) before validating. */
  function normalizeEmail(s) {
    return foldWidth(s).replace(/。/g, ".").replace(/\s+/g, "").toLowerCase();
  }
  /* Same IME trap in the password box: registering with a full-width
     password (ａｂｃ１２３) succeeded, then the half-width abc123 was
     rejected as a wrong password — the dots look identical. Fold
     width (and drop zero-width marks) at register, login and
     change-password alike; case and spaces are part of the password
     and stay untouched. */
  function normalizePassword(s) {
    return foldWidth(s);
  }
  function normalize(s) {
    return foldWidth(s).toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[.,!?;:，。！？；：、"“”«»「」『』]/g, " ")
      .replace(/[-‐‑‒–—―]/g, " ")
      .replace(/\s+/g, " ").trim();
  }
  /* Contractions and British/American spellings are the same answer:
     "I'm a student" against the stored "I am a student" (33 quiz
     fill/translate items, 133 pattern back-translations), "do not"
     against "don't", or "color" against "colour" used to grade wrong
     and land in the wrong book. Canonicalize both sides token by
     token before comparing; only unambiguous forms are mapped
     (possessive 's, four/for, storey/story stay distinct), and a
     missing apostrophe ("dont") still counts as a spelling slip. */
  var CANON = {
    "don't": "do not", "doesn't": "does not", "didn't": "did not",
    "can't": "cannot", "won't": "will not", "isn't": "is not",
    "aren't": "are not", "wasn't": "was not", "weren't": "were not",
    "haven't": "have not", "hasn't": "has not", "hadn't": "had not",
    "wouldn't": "would not", "shouldn't": "should not",
    "couldn't": "could not", "mustn't": "must not",
    "it's": "it is", "that's": "that is", "there's": "there is",
    "what's": "what is", "here's": "here is", "let's": "let us",
    /* Same contraction family, previously missing: stored "where is
       the bank" (d15) rejected "Where's the bank?", and "I would have
       caught the train" (d101) rejected "I would've caught...".
       Wh-'s and modal-'ve are unambiguous here (who's = who is, like
       he's/she's above); there're/what're likewise. */
    "who's": "who is", "how's": "how is", "where's": "where is",
    "when's": "when is", "why's": "why is",
    "there're": "there are", "what're": "what are",
    "would've": "would have", "could've": "could have",
    "should've": "should have", "must've": "must have",
    "might've": "might have",
    "i'm": "i am", "you're": "you are", "we're": "we are",
    "they're": "they are", "he's": "he is", "she's": "she is",
    "i've": "i have", "you've": "you have", "we've": "we have",
    "they've": "they have", "i'll": "i will", "you'll": "you will",
    "he'll": "he will", "she'll": "she will", "we'll": "we will",
    "they'll": "they will", "it'll": "it will",
    "i'd": "i would", "you'd": "you would", "he'd": "he would",
    "it'd": "it would",
    "she'd": "she would", "we'd": "we would", "they'd": "they would",
    colour: "color", colours: "colors", favourite: "favorite",
    favourites: "favorites", neighbour: "neighbor",
    neighbours: "neighbors", neighbourhood: "neighborhood",
    neighbourhoods: "neighborhoods", behaviour: "behavior", honour: "honor",
    labour: "labor", flavour: "flavor", harbour: "harbor",
    humour: "humor", endeavour: "endeavor", rumour: "rumor",
    organise: "organize", organised: "organized",
    organisation: "organization", realise: "realize",
    recognised: "recognized", recognise: "recognize",
    emphasise: "emphasize", emphasised: "emphasized",
    apologise: "apologize", minimise: "minimize", maximise: "maximize",
    utilise: "utilize", analyse: "analyze", centre: "center",
    theatre: "theater", metre: "meter", litre: "liter", fibre: "fiber",
    /* -tre plurals + kilometre: day60 dictation "five kilometres"
       rejected American "kilometers"; centres/metres/litres occur in
       lesson sentences the same way. */
    centres: "centers", metres: "meter", meters: "meter",
    litres: "liter", liters: "liter",
    kilometre: "kilometer", kilometres: "kilometer",
    kilometers: "kilometer",
    programme: "program", programmes: "programs",
    travelled: "traveled", travelling: "traveling",
    cancelled: "canceled", labelled: "labeled", modelled: "modeled",
    practise: "practice", practised: "practiced",
    licence: "license", defence: "defense", offence: "offense",
    pretence: "pretense", grey: "gray", cheque: "check",
    pyjamas: "pajamas", aluminium: "aluminum", moustache: "mustache",
    sceptical: "skeptical", enrol: "enroll", fulfil: "fulfill",
    judgement: "judgment", ageing: "aging", likeable: "likable",
    sizeable: "sizable", kerb: "curb",
    /* -ise/-isation words that actually occur in typed answers and
       vocab terms (globalisation day 120, urbanisation day 169,
       standardised test day 125, practising day 167): the American
       spelling graded wrong even though a sibling question already
       accepted "globalization". */
    globalisation: "globalization", urbanisation: "urbanization",
    standardise: "standardize", standardised: "standardized",
    memorisation: "memorization", nominalisation: "nominalization",
    civilisation: "civilization", practising: "practicing",
    /* Same sweep over every typed answer source (vocab terms, quiz,
       pattern back-translations) found four more: favour (d72
       "be in favour of"), summarise (d116), penalise (d163) and
       subsidise (d163 back-translation) still rejected favor /
       summarize / penalize / subsidize. */
    /* Inflected forms of the -ise/-yse/-our words above: the base
       forms folded but "We analysed survey answers" (dictation)
       rejected "analyzed", "The manager apologised" rejected
       "apologized", and colourful/memorised/recognising likewise. */
    analysed: "analyzed", analysing: "analyzing",
    apologised: "apologized", apologising: "apologizing",
    colourful: "colorful", colourfully: "colorfully",
    memorise: "memorize", memorised: "memorized",
    memorising: "memorizing", recognising: "recognizing",
    generalised: "generalized", generalise: "generalize",
    symbolise: "symbolize", symbolised: "symbolized",
    standardising: "standardizing",
    favour: "favor", favours: "favors",
    summarise: "summarize", summarised: "summarized",
    summarises: "summarizes", summarising: "summarizing",
    penalise: "penalize", penalised: "penalized",
    subsidise: "subsidize", subsidised: "subsidized",
    /* Inflection leftovers of the -ise/-gement bases above: the
       base forms folded but "If he practises speaking every day"
       (d37 reading), "the brain organises new information" (d141
       reading), "subsidising bus fares" (d163), "without
       acknowledgement" (d135) and "different judgements" (d127
       reading) still rejected practices / organizes / subsidizing /
       acknowledgment / judgments. */
    practises: "practices", organises: "organizes",
    subsidising: "subsidizing",
    acknowledgement: "acknowledgment",
    acknowledgements: "acknowledgments",
    judgements: "judgments",
    /* Hyphenated compound vocab (hard-working d59, well-being d124,
       note-taking d137, evidence-based d180: 15 terms) is also written
       glued (hardworking, wellbeing, notetaking); normalize turns the
       stored hyphen into a space, so map the glued form to the same
       two words. Only these recognized compounds, never arbitrary
       glued spacing (astudent, everyday vs every day stay distinct). */
    rmb: "yuan", cny: "yuan",
    /* "twice" is "two times" everywhere it is stored (d46 "take
       this medicine twice a day", d34 vocab, d157 "twice as many",
       dictation "been twice with my family"), but writing the
       spelled-out form graded wrong. "once" is NOT mapped here:
       bare "once" can mean "formerly" (d60 "Once, there was a
       small village"); only its rate form folds, in canon below. */
    twice: "2 times",
    /* Unit abbreviations are the same answer spelled out: the day60
       dictation "five kilometres" rejected "5 km", and the day40
       vocab 公斤 (kilo) rejected "kg". Units canonicalize to the
       singular, so the abbreviation and the spelled-out form agree
       at any amount: "1 km" used to fold to "1 kilometers" and miss
       "one kilometre", "5 kms" / "2 kg" (for "two kilos") / "10
       mins" (d97 "ten minutes", d178 "two minutes") / "1 hr" (d44
       "one hour") all graded wrong. "lb(s)" is deliberately NOT
       mapped to pounds: the d148 rent is money, not weight. */
    km: "kilometer", kms: "kilometer", kg: "kilo",
    kilos: "kilo", kilogram: "kilo", kilograms: "kilo",
    min: "minute", mins: "minute", minutes: "minute",
    hr: "hour", hrs: "hour", hours: "hour",
    /* "in secs" for the d69 reading "in seconds"; maps straight to
       the plural so it never hits second -> 2nd. */
    sec: "seconds", secs: "seconds",
    /* Clipped and full forms of the same word: the course itself
       teaches both (television d27 vocab vs TV d31 pattern, phone
       d19 vs telephone d88, advertisement d51/d74/d127 vs ad,
       bike/fridge/photo/exam/plane vocab vs bicycle/refrigerator/
       photograph/examination/airplane), and maths d38 is American
       math like colour/color. Typing the other form graded wrong.
       Plurals map to the clipped plural; distinct words sharing a
       prefix (television/telephone, ad/add, exam/example) never
       collide because only whole tokens map. */
    television: "tv", televisions: "tvs",
    telephone: "phone", telephones: "phones",
    advertisement: "ad", advertisements: "ads",
    bicycle: "bike", bicycles: "bikes",
    refrigerator: "fridge", refrigerators: "fridges",
    photograph: "photo", photographs: "photos",
    examination: "exam", examinations: "exams",
    airplane: "plane", airplanes: "planes",
    aeroplane: "plane", aeroplanes: "planes",
    maths: "math", mathematics: "math",
    /* Standard variant spellings of stored answers: "Are you OK?"
       (d6) rejected "okay", "Thanks for your message" (d92) and
       the day1 term "thank you" rejected each other's form, the
       day60 fill "learned" rejected British "learnt", and lesson
       sentences' "towards"/"afterwards" rejected "toward"/
       "afterward". Whole tokens only ("forward", bare "thank"
       stay distinct); two-word "good bye" folds in canon below. */
    okay: "ok", thanks: "thank you", learnt: "learned",
    towards: "toward", afterwards: "afterward",
    /* Same variant family: "until" is a taught term (d41, "not
       until" d105/d145, translate "Not until midnight did the rain
       stop") but the equally standard "till" / "not till" graded
       wrong, and "while she was walking..." (d33) rejected British
       "whilst". Only these conjunction forms fold; the noun/verb
       "till" (cash till, till the soil) is never a stored answer. */
    till: "until", "'til": "until", whilst: "while",
    /* Same adverb-variant family: "firstly" is a taught term (d93)
       and the d93/d171 translate answers store "Firstly, ...
       Secondly, ...", but the equally standard "First, ... Second,
       ..." graded wrong. Map straight to the ordinal digit form
       first/second already fold to below. "among" (d174) likewise
       rejected "amongst", and the -wards adverbs stored in lessons
       (backwards d171, outwards d121, eastwards d159, upward
       d115/d156) rejected their -ward/-wards twin. "forwards" is
       deliberately NOT mapped: "look forwards to" is wrong. */
    firstly: "1st", secondly: "2nd", thirdly: "3rd",
    fourthly: "4th", fifthly: "5th",
    amongst: "among", amidst: "amid",
    backwards: "backward", upwards: "upward",
    downwards: "downward", inwards: "inward",
    outwards: "outward", eastwards: "eastward",
    westwards: "westward", northwards: "northward",
    southwards: "southward", homewards: "homeward",
    /* Calendar abbreviations are the same date: stored answers
       carry full month/weekday names ("7 April" and "15 March"
       d173, "in June" d11, "since January" d61, "on Monday"),
       but the standard written abbreviation ("7 Apr", "in Jun",
       "on Mon") graded wrong. Whole tokens only; "sat"/"sun" are
       deliberately NOT mapped (sat = past of sit, sun = the sun),
       and "may" is already the full month name. The date-reorder
       fold below then also accepts "Apr 7" / "7th Apr". */
    jan: "january", feb: "february", mar: "march", apr: "april",
    jun: "june", jul: "july", aug: "august", sep: "september",
    sept: "september", oct: "october", nov: "november",
    dec: "december",
    mon: "monday", tue: "tuesday", tues: "tuesday",
    wed: "wednesday", thu: "thursday", thur: "thursday",
    thurs: "thursday", fri: "friday",
    /* Full/informal forms of stored titles and family words: "May I
       speak to Mr Wang" (d58, dictation d43) rejected "Mister Wang",
       "my grandma's house" (d26 dictation) rejected "grandmother's",
       "This is my mother/father" (d3) rejected mum/mom/dad.
       Possessives map too (the token keeps its apostrophe). Ms/Miss
       and Mr/Mrs are different titles and never fold into each
       other; the verb "miss" stays itself. */
    mister: "mr",
    grandmother: "grandma", "grandmother's": "grandma's",
    grandmothers: "grandmas",
    grandfather: "grandpa", "grandfather's": "grandpa's",
    grandfathers: "grandpas",
    mum: "mother", mom: "mother",
    "mum's": "mother's", "mom's": "mother's",
    dad: "father", "dad's": "father's",
    hardworking: "hard working", fulltime: "full time",
    parttime: "part time", selfcontrol: "self control",
    wellbeing: "well being", notetaking: "note taking",
    longterm: "long term", selfdiscipline: "self discipline",
    tradeoff: "trade off", errorfree: "error free",
    selfcorrect: "self correct", selfassurance: "self assurance",
    selfassessment: "self assessment", evidencebased: "evidence based",
    /* Ordinal words are the same answer as the digit form, like the
       cardinal words numbersToDigits already folds ("ten" = "10"):
       "2nd floor" for the day43 dictation "second floor" graded
       wrong. Compound ordinals ("twenty-first" -> "twenty 1st") are
       combined in canon below; a wrong suffix ("1th") stays wrong. */
    first: "1st", second: "2nd", third: "3rd", fourth: "4th",
    fifth: "5th", sixth: "6th", seventh: "7th", eighth: "8th",
    ninth: "9th", tenth: "10th", eleventh: "11th", twelfth: "12th",
    thirteenth: "13th", fourteenth: "14th", fifteenth: "15th",
    sixteenth: "16th", seventeenth: "17th", eighteenth: "18th",
    nineteenth: "19th", twentieth: "20th", thirtieth: "30th",
    fortieth: "40th", fiftieth: "50th", sixtieth: "60th",
    seventieth: "70th", eightieth: "80th", ninetieth: "90th",
    hundredth: "100th", thousandth: "1000th"
  };
  /* Spelled-out numbers are the same answer as digits: six typed
     answers carry digits (500 students d108, between 2010 and 2020
     d115, 450 pounds d148, 30 and 45 d158, 40% d109/d157) and
     "five hundred", "twenty ten", "four hundred and fifty",
     "forty-five" or "forty percent" all graded wrong. Rewrite each
     English number phrase (including year readings like "twenty
     ten" / "nineteen ninety nine" / "twenty oh five") to digits on
     both sides. The grammar is strict enough that "one two" never
     collapses into three. */
  var NUM_SMALL = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4,
    five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
    twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19 };
  var NUM_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  function numUnder100(t, i) {
    if (NUM_TENS[t[i]] != null) {
      var v = NUM_TENS[t[i]], n = i + 1;
      if (NUM_SMALL[t[n]] >= 1 && NUM_SMALL[t[n]] <= 9) { v += NUM_SMALL[t[n]]; n++; }
      return [v, n];
    }
    if (t[i] === "oh" && NUM_SMALL[t[i + 1]] >= 1 && NUM_SMALL[t[i + 1]] <= 9) {
      return [NUM_SMALL[t[i + 1]], i + 2]; /* year tail: twenty oh five */
    }
    if (NUM_SMALL[t[i]] != null) return [NUM_SMALL[t[i]], i + 1];
    return null;
  }
  function numUnder1000(t, i) {
    var ones = NUM_SMALL[t[i]];
    if ((ones >= 1 && ones <= 9) || t[i] === "a" || t[i] === "an") {
      if (t[i + 1] === "hundred") {
        var v = (ones || 1) * 100, n = i + 2;
        if (t[n] === "and" && numUnder100(t, n + 1)) n++;
        var rest = numUnder100(t, n);
        if (rest) { v += rest[0]; n = rest[1]; }
        return [v, n];
      }
    }
    return numUnder100(t, i);
  }
  function numPhrase(t, i) {
    /* Year reading first: head 10-99 + tail 0-99 where the tail is
       not a bare 1-9 (that is a plain cardinal: "forty five" = 45,
       never 4005), and no scale word follows. */
    var head = numUnder100(t, i);
    if (head && head[0] >= 10) {
      var tail = numUnder100(t, head[1]);
      var tailOk = tail && !(tail[1] === head[1] + 1 &&
        NUM_SMALL[t[head[1]]] >= 1 && NUM_SMALL[t[head[1]]] <= 9);
      if (tailOk && t[tail[1]] !== "hundred" &&
          t[tail[1]] !== "thousand" && t[tail[1]] !== "million") {
        return [head[0] * 100 + tail[0], tail[1]];
      }
    }
    if (t[i] === "hundred" || t[i] === "thousand" || t[i] === "million") {
      return [{ hundred: 100, thousand: 1000, million: 1000000 }[t[i]], i + 1];
    }
    var base = numUnder1000(t, i);
    if (!base && (t[i] === "a" || t[i] === "an") &&
        (t[i + 1] === "thousand" || t[i + 1] === "million")) {
      base = [1, i + 1];
    }
    if (!base) return null;
    var total = 0, value = base[0], n = base[1];
    var scales = { thousand: 1000, million: 1000000 };
    while (scales[t[n]]) {
      total += value * scales[t[n]];
      n++;
      if (t[n] === "and" && numUnder1000(t, n + 1)) n++;
      var part = numUnder1000(t, n);
      if (!part) { value = 0; break; }
      value = part[0]; n = part[1];
    }
    return [total + value, n];
  }
  function numbersToDigits(words) {
    var out = [];
    for (var i = 0; i < words.length;) {
      var p = numPhrase(words, i);
      if (p && p[1] > i) { out.push(String(p[0])); i = p[1]; }
      else { out.push(words[i]); i++; }
    }
    return out;
  }
  function ordinalSuffix(n) {
    if (n % 100 >= 11 && n % 100 <= 13) return "th";
    return { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
  }
  /* 's before a past participle is has, not is ("She's already
     finished her work" for the stored "she has already finished her
     work", "It's been raining"), and 'd before one is had, not would
     ("I'd finished"). CANON folds them to is/would, so fold back to
     has/had only in that position (optional already/never/just/not
     between); "she is tired" (adjective, excluded below) and "I would
     like" stay themselves, and base-form participles (read/set/run)
     never trigger the would->had fold, so "I would read it" stays
     distinct from "I had read it". */
  var PARTICIPLE = "(?:been|done|gone|seen|made|taken|given|written|" +
    "spoken|chosen|forgotten|begun|brought|bought|thought|taught|caught|" +
    "sold|told|found|left|felt|kept|met|paid|said|sent|spent|built|" +
    "grown|known|shown|drawn|driven|eaten|fallen|flown|worn|won|lost|" +
    "held|stood|understood|woken|broken|heard|fed|led|hidden|beaten|" +
    "bitten|blown|thrown|torn|risen|shaken|stolen|frozen|ridden|rung|" +
    "sung|sunk|swum|" +
    "(?!(?:tired|married|interested|excited|worried|surprised|pleased|" +
    "satisfied|bored|scared|used|based|called|named|located)\\b)" +
    "[a-z]{2,}ed)";
  var ADV = "((?:(?:already|never|just|ever|recently|also|not|still) ){0,2})";
  var S_HAS = new RegExp("\\b(he|she|it|that|there|what|who|how|where|" +
    "when|why|here) is " + ADV + "(" + PARTICIPLE + "|read)\\b", "g");
  var D_HAD = new RegExp("\\b(i|you|he|she|we|they|it) would " + ADV +
    "(" + PARTICIPLE + ")\\b", "g");
  function canon(s) {
    /* "40%" and "40 percent" are the same answer (day 109 accepted
       the spelled-out form, day 157 did not). Currency symbols and
       thousands commas likewise: "£450" / "1,000" vs the stored
       "450 pounds" / "1000". */
    /* Slash is a separator like ";" and "," (the stored accept is
       "am / is", so "am/is" must pass too), and a glued letter-digit
       token is the same answer spaced out: the stored mnemonic
       "task2 first plan 5 minutes write 32 check 3" rejected both
       "task 2 ..." and "task two ...". */
    s = String(s == null ? "" : s)
      /* Speaker label, not sentence content: dictations d166/d168/d176
         start "Candidate: I work as ..."; omitting the label is the
         correct dictation. Only the colon form is a label. */
      .replace(/^\s*candidate\s*:\s*/i, "")
      /* On-the-hour digital clock: "10:30" already folds to the same
         tokens as half past ten (the colon becomes a space below),
         but "at 6:00" for the stored "at six" (d42, meeting at three
         d41) kept a stray "00" and graded wrong, as did British
         "11.00" for eleven o'clock and the full-width colon/digits a
         Chinese keyboard makes ("6：00"). Fold H:00/H.00 for real
         clock hours to the bare hour the o'clock fold below
         produces, before the colon/dot becomes a space; "6.000"
         (three decimals), "100.00" and "24:00" never match, and
         18:00 stays 18, never six. */
      .replace(/[０-９：]/g, function (c) {
        return c === "：" ? ":" : String(c.charCodeAt(0) - 0xFF10);
      })
      .replace(/\b0?([0-9]|1[0-9]|2[0-3])[:.]00(?!\d)/g, "$1")
      /* Fractions before the slash fold destroys them: "1/3 of the
         homes" for the d121 listening "a third of the homes" (and
         d175 "one third chose"), 1/2 for half, 1/4 for quarter all
         graded wrong. Unicode fraction glyphs (½ from an IME, NFKC
         would split them) fold the same way. */
      .replace(/½/g, " half ").replace(/⅓/g, " one third ")
      .replace(/¼/g, " quarter ").replace(/⅔/g, " two thirds ")
      .replace(/¾/g, " three quarters ")
      .replace(/\b1\s*[/⁄]\s*2\b/g, " half ")
      .replace(/\b1\s*[/⁄]\s*3\b/g, " one third ")
      .replace(/\b1\s*[/⁄]\s*4\b/g, " quarter ")
      .replace(/\b2\s*[/⁄]\s*3\b/g, " two thirds ")
      .replace(/\b3\s*[/⁄]\s*4\b/g, " three quarters ")
      .replace(/[/\\]/g, " ")
      .replace(/([a-zA-Z])(\d)/g, "$1 $2")
      .replace(/(\d)([a-zA-Z])/g, "$1 $2")
      /* Remaining unit symbols, digit-bound only so a bare letter
         stays itself: "100 m" (d84 "100 metres", 300m d174),
         "20 l" (d40 "twenty litres"), "39°" (d46 "thirty-nine
         degrees"). CANON already folds metres/litres to the same
         singular meter/liter these produce. */
      .replace(/\b(\d+) m\b/gi, "$1 meter")
      .replace(/\b(\d+) l\b/gi, "$1 liter")
      .replace(/(\d)\s*°\s*c\b/gi, "$1 degrees")
      .replace(/(\d)\s*°/g, "$1 degrees")
      .replace(/£\s*(\d[\d,]*)/g, "$1 pounds")
      .replace(/\$\s*(\d[\d,]*)/g, "$1 dollars")
      .replace(/€\s*(\d[\d,]*)/g, "$1 euros")
      /* Yuan was the missing currency: the day17 dictation stores
         "forty yuan" but "¥40" (and the full-width ￥ from a Chinese
         keyboard, and "RMB 40" / "CNY 40") graded wrong. */
      .replace(/[¥￥]\s*(\d[\d,]*)/g, "$1 yuan")
      .replace(/(\d[\d,]*)\s*[¥￥]/g, "$1 yuan")
      .replace(/\b(?:rmb|cny)\s*(\d[\d,]*)/gi, "$1 yuan")
      /* "5 p.m." is "5 pm" (quiz d94 answer "5 pm / station"):
         without this, normalize turned the dots into spaces and
         "p m" never matched. Only the dotted form folds, so the
         verb "am" is untouched. */
      .replace(/\ba\.m\.?(?![a-z])/gi, "am")
      .replace(/\bp\.m\.?(?![a-z])/gi, "pm")
      /* "e.g." is the written abbreviation of "for example" (the
         d137 example teaches marking examples with 'e.g.'); without
         this, normalize turned the dots into spaces and "e g" never
         matched the stored phrase. Only the dotted form folds. */
      .replace(/\be\.g\.?(?![a-z])/gi, "for example")
      .replace(/£/g, " pounds ").replace(/\$/g, " dollars ")
      .replace(/€/g, " euros ").replace(/[¥￥]/g, " yuan ")
      .replace(/(\d),(?=\d)/g, "$1");
    var words = normalize(s).replace(/%/g, " percent ").split(" ")
      .filter(Boolean).map(function (w) {
      return CANON[w] || w;
    }).join(" ")
      .replace(S_HAS, "$1 has $2$3")
      .replace(D_HAD, "$1 had $2$3")
      .replace(/\bcan not\b/g, "cannot")
      /* Recognized spaced/hyphenated variants of stored glued terms:
         e-mail (email d19/d47), web site (website d80), on-line
         (online d50). Hyphens already became spaces above. */
      /* Day1 vocab "goodbye" is also written "good bye". */
      .replace(/\bgood bye\b/g, "goodbye")
      /* "a lot of" (taught vocab term) and "lots of" (listening
         d32/d84) are the same quantifier; typed spelling/review
         graded each form wrong against the other. Bare adverb
         "a lot" has no "of" and stays itself. */
      .replace(/\blots of\b/g, "a lot of")
      /* "plenty of" (d40 充足的；很多 "We have plenty of time") and
         "a lot of" (d28/d70 很多/许多 "a lot of homework/people",
         quiz d101 "saved a lot of money") are the same quantifier
         before a noun, but typing one where the other is stored
         graded wrong. Only before a following word folds, so the
         bare terms stay distinct and adverbial "thanks a lot" /
         "a lot better" (no "of") can never take "plenty of". */
      .replace(/\bplenty of (?=[a-z])/g, "a lot of ")
      /* "many" (d28 许多（可数） "Many people like football"),
         "much" (d28 许多（不可数） "How much water") and
         "a lot of" (d28/d70 很多/许多 "a lot of homework",
         "There are a lot of people here") are taught in the same
         lesson for the same gloss, but typing one where another
         is stored ("Many people like football" for the a-lot-of
         example, "much homework" for the stored a lot of) graded
         wrong. Fold a lot of onto many before a plural noun and
         onto much before an uncountable one (one optional
         adjective or determiner in between: "a lot of young
         people", "a lot of the water" -> "many of the ...").
         Bare "a lot of", adverbial "thanks a lot", a singular
         countable ("a lot of book") and degree frames that
         cannot take a lot of ("how/so/too a lot of people")
         never fold. */
      .replace(/\ba lot of ((?:the|these|those|my|your|his|her|their|our) )?([a-z]+)(?: ([a-z]+))?/g,
        function (m, det, w1, w2, offset, whole) {
          if (/(?:^| )(?:how|so|too|as) $/.test(whole.slice(0, offset)))
            return m;
          var UNCOUNT = { homework: 1, time: 1, money: 1, water: 1,
            fun: 1, information: 1, advice: 1, furniture: 1,
            equipment: 1, traffic: 1, work: 1, research: 1,
            evidence: 1, progress: 1, knowledge: 1, music: 1,
            rain: 1, snow: 1, food: 1, rice: 1, bread: 1, sugar: 1,
            salt: 1, oil: 1, air: 1, space: 1, help: 1, support: 1,
            effort: 1, energy: 1, attention: 1, milk: 1, coffee: 1,
            tea: 1, news: 1, health: 1, education: 1, pollution: 1,
            waste: 1, paper: 1, glass: 1, wood: 1, plastic: 1,
            metal: 1, electricity: 1, power: 1, experience: 1,
            patience: 1, confidence: 1, courage: 1, love: 1,
            happiness: 1, safety: 1, freedom: 1, beauty: 1,
            nature: 1, data: 1, stress: 1, land: 1, room: 1 };
          var IRREG = { people: 1, children: 1, men: 1, women: 1,
            feet: 1, teeth: 1, geese: 1, mice: 1, oxen: 1 };
          var kind = function (w) {
            if (!w) return null;
            if (UNCOUNT[w]) return "much";
            if (IRREG[w]) return "many";
            if (w.length > 2 && /s$/.test(w) &&
                !/(?:ss|us|is)$/.test(w)) return "many";
            return null;
          };
          var k1 = kind(w1);
          if (k1)
            return k1 + (det ? " of " + det : " ") + w1 +
              (w2 ? " " + w2 : "");
          var k2 = kind(w2);
          if (k2)
            return k2 + (det ? " of " + det : " ") + w1 + " " + w2;
          return m;
        })
      /* "some" (d28 一些（肯定句） "I have some apples for you")
         and "a few" (d28 几个；少数 "I have a few friends in the
         city", d40/d70 几个；一些 "I have a few questions") are
         the same small-quantity quantifier before a plural
         countable noun, but swapping them graded wrong. Only that
         frame folds (one optional adjective in between: "a few
         good friends"): the bare terms stay distinct, "any"
         （疑问/否定 contrast taught in the same lesson) never
         folds, "only a few" keeps its scarcity emphasis ("only
         some friends" is not the same), a singular or
         uncountable noun ("a few water/news") never folds, and
         negative "few friends" (no "a") is untouched. */
      .replace(/\ba few ([a-z]+)(?: (?=([a-z]+)))?/g,
        function (m, w1, w2, offset, whole) {
          if (/(?:^| )(?:only|just) $/.test(whole.slice(0, offset)))
            return m;
          var IRREG = { people: 1, children: 1, men: 1, women: 1,
            feet: 1, teeth: 1, geese: 1, mice: 1, oxen: 1 };
          var plural = function (w) {
            return !!w && w !== "news" && (IRREG[w] ||
              (w.length > 2 && /s$/.test(w) &&
               !/(?:ss|us|is)$/.test(w)));
          };
          if (plural(w1) || plural(w2))
            return "some " + w1 + (w2 ? " " : "");
          return m;
        })
      /* "meet" (d30 见面 "Let us meet at the station") and
         "meet up" (d92 碰面；见面 "Shall we meet up after
         school?", back-translation "would you like to meet up
         this weekend") are the same intransitive get-together
         verb, but typing one where the other is stored graded
         wrong. Only the intransitive use folds (end of answer,
         or a time/place/with/for phrase follows): transitive
         "meet our clients" / "meet me at 5" cannot take "up",
         so "meet up our clients" stays wrong, and the noun
         "meeting" （会议， followed by "is") never folds. */
      .replace(/\bmeet up(?=$| (?:at|after|before|this|on|in|with|for|every|tomorrow|tonight|today|later|soon|again|there|here|and)\b)/g,
        "meet")
      /* "movie" is the taught term (d20 电影 "We watch a movie on
         Friday night") while "film" is the word stored across the
         course ("Did you see the film?" d32 back-translation,
         dictation "The film was about a doctor." d70, "makes short
         films" d66), but typing one where the other is stored
         graded wrong. Only the cinema noun folds (after a
         determiner/adjective, before a copula or noun modifier,
         the plural, or the bare term): verb "film the concert /
         to film it", "filming/filmed" and science "thin film"
         never fold. */
      .replace(/\bfilms\b/g, "movies")
      .replace(/(^| )(a|an|the|this|that|these|those|my|your|his|her|its|our|their|new|old|good|great|short|long|first|last|next|same|funny|boring|best|favourite|favorite) film\b/g,
        "$1$2 movie")
      .replace(/\bfilm(?= (?:was|is|had|has|starts|started|begins|began|about|festival|industry|club|night)\b)/g,
        "movie")
      .replace(/^film$/, "movie")
      /* "difficult" (d29 难的 "Chinese characters are difficult
         for him", d140 "Mark difficult items") and adjectival
         "hard" (d83/d89/d97 "It is hard to...", d98 "learning is
         hard", d140 "hard items", d178 "a hard question") are the
         same adjective, but typing one where the other is stored
         graded wrong. "difficult" is always that adjective, so it
         folds onto "hard" (more/most difficult -> harder/hardest);
         adverbial "hard" (study/work/rain hard, d37/d39/d60) is
         never produced by the fold, so "study difficult" stays
         wrong, and the bare terms keep their own gloss nuance
         （难的 vs 努力地） and stay distinct. */
      .replace(/\bmore difficult\b/g, "harder")
      .replace(/\bmost difficult\b/g, "hardest")
      .replace(/\b(is|are|was|were|be|been|being|feels|felt|becomes|became|seems|seemed|sounds|sounded|looks|looked|remains|remained|gets|got|extremely|very|too|so|really|quite) difficult\b/g,
        "$1 hard")
      .replace(/\bdifficult (?=(?:items?|questions?|projects?|decisions?|times?|tasks?|sections?|paragraphs?|final|training|words?|language|subjects?|exams?|tests?|lessons?|work)\b)/g,
        "hard ")
      /* "kind" (d53 善良的；友好的 "My English teacher is kind",
         "a kind driver found the bag") and "friendly" (d59 友好的
         "The young teacher is friendly", "My colleagues are friendly
         and helpful") are the same adjective in these sentences, but
         typing one where the other is stored graded wrong. "friendly"
         is always that adjective, so it folds onto "kind" (including
         friendlier/friendliest and "it was friendly of you"); only
         "what/which friendly of" — the noun sense "what kind of
         house" mistyped — must stay wrong, so that form is parked
         before the fold and restored after. */
      .replace(/\b(what|which) friendly of\b/g, "$1 friendlyof")
      .replace(/\bfriendlier\b/g, "kinder")
      .replace(/\bfriendliest\b/g, "kindest")
      .replace(/\bfriendly\b/g, "kind")
      .replace(/\bfriendlyof\b/g, "friendly of")
      /* "look for" (d42/d61/d98 寻找 "I am looking for my glasses",
         "They have been looking for a flat since June", "Many
         students look for part-time jobs") and "search for" (d95
         搜索；寻找 "Search for the word in the text") are the same
         try-to-find verb, but typing one where the other is stored
         graded wrong. Only the verb phrase with "for" folds
         (search/searches/searched/searching for -> the look
         forms); the noun "a search for ..." and bare "search"
         (search the text / search engine) cannot take "look"
         and stay distinct. */
      .replace(/(^| )([a-z']+ )?(search|searches|searched|searching) for\b/g,
        function (m, sp, pre, verb) {
          if (verb === "search" && pre &&
              /^(a|an|the|this|that|long|quick|careful|new) $/.test(pre))
            return m;
          var map = { search: "look", searches: "looks",
                      searched: "looked", searching: "looking" };
          return sp + (pre || "") + map[verb] + " for";
        })
      /* "lead to" and "result in" are taught side by side in d110
         with the same gloss 导致 ("Poor diet can lead to illness" /
         "The delay resulted in higher costs", and the d110 pattern
         hint itself says 换 result in), but typing one where the
         other is stored graded wrong. Only the cause verb folds
         (result/results/resulted/resulting in -> the lead forms,
         bare term included): the noun "the result in the table",
         physical "the road leads to the station" (a place object
         cannot take "result in"), "led the team to victory" and
         the fixed phrase "as a result" stay distinct. */
      .replace(/^result in$/, "lead to")
      /* Skeleton fragments end at the phrase ("which results in",
         d163): fold the trailing form too, or the skeleton no
         longer sits inside its own canon-folded answer. */
      .replace(/(^| )([a-z']+ )?(result|results|resulted|resulting) in$/g,
        function (m, sp, pre, verb) {
          if ((verb === "result" || verb === "results") && pre &&
              /^(a|an|the|this|that|these|those|my|your|his|her|its|our|their|same|final|main|overall) $/.test(pre))
            return m;
          var map = { result: "lead", results: "leads",
                      resulted: "led", resulting: "leading" };
          return sp + (pre || "") + map[verb] + " to";
        })
      .replace(/(^| )([a-z']+ )?(result|results|resulted|resulting) in ([a-z]+)(?: ([a-z]+))?/g,
        function (m, sp, pre, verb, obj, obj2) {
          var place = /^(station|school|college|university|hospital|airport|village|town|city|door|gate|bridge|park|shop|store|market|office|home|house|room|building|centre|center|library|museum|hotel|restaurant|beach|sea|river|lake|mountain|forest|garden|street|road)$/;
          if (place.test(obj) ||
              (/^(a|an|the|this|that)$/.test(obj) && obj2 && place.test(obj2)))
            return m;
          if (verb === "result" && pre &&
              /^(a|an|the|this|that|these|those|my|your|his|her|its|our|their|same|final|main|overall|first|last) $/.test(pre))
            return m;
          if (verb === "results" && pre &&
              /^(the|these|those) $/.test(pre) &&
              /^(a|an|the|this|that|these|those)$/.test(obj))
            return m;
          var map = { result: "lead", results: "leads",
                      resulted: "led", resulting: "leading" };
          return sp + (pre || "") + map[verb] + " to " + obj +
            (obj2 ? " " + obj2 : "");
        })
      /* "cause" as a verb (d110 导致, "Smoking can cause serious
         illness") and "lead to" (d110 导致, "Poor diet can lead to
         illness") are taught in the same lesson with the same gloss,
         but typing one where the other is stored graded wrong.
         Only the verb with a following object folds
         (cause/causes/caused/causing -> lead/leads/led/leading to):
         the noun ("a major cause of disease", "the main cause",
         "two main causes", "causes and solutions"), the passive
         "caused by traffic", "cause for concern", a place object
         ("the road leads to the station" cannot take "causes"),
         "caused him to leave" (lead takes its object before "to")
         and the bare term stay distinct. */
      .replace(/(^| )([a-z']+ )?(cause|causes|caused|causing) ([a-z]+)(?: ([a-z]+))?/g,
        function (m, sp, pre, verb, obj, obj2) {
          if (/^(of|for|by|and|or|is|are|was|were|to)$/.test(obj))
            return m;
          if (pre &&
              /^(a|an|the|this|that|these|those|my|your|his|her|its|our|their|main|major|root|principal|key|one|two|three|first|only|real|true|possible|common|same|final|overall) $/.test(pre))
            return m;
          var place = /^(station|school|college|university|hospital|airport|village|town|city|door|gate|bridge|park|shop|store|market|office|home|house|room|building|centre|center|library|museum|hotel|restaurant|beach|sea|river|lake|mountain|forest|garden|street|road)$/;
          if (place.test(obj) ||
              (/^(a|an|the|this|that)$/.test(obj) && obj2 && place.test(obj2)))
            return m;
          var map = { cause: "lead", causes: "leads",
                      caused: "led", causing: "leading" };
          return sp + (pre || "") + map[verb] + " to " + obj +
            (obj2 ? " " + obj2 : "");
        })
      /* "contribute to" (d139 促成；导致, quiz fill "Stress can ____
         poor sleep", d134 "A number of factors contribute to traffic
         congestion") fills the same cause slot as "lead to" /
         "result in" (d110 导致, already folded above), but typing
         one where the other is stored graded wrong. Only the cause
         sense folds (bare fill answer and trailing skeleton form
         included): donating/effort toward a charity, fund, project
         or discussion, counting toward a score, and contributing
         to well-being cannot take "lead to" and stay distinct. */
      .replace(/^contribute to$/, "lead to")
      .replace(/(^| )(contribute|contributes|contributed|contributing) to$/g,
        function (m, sp, verb) {
          var map = { contribute: "lead", contributes: "leads",
                      contributed: "led", contributing: "leading" };
          return sp + map[verb] + " to";
        })
      .replace(/\b(contribute|contributes|contributed|contributing) to ([a-z]+)(?: ([a-z]+))?(?: ([a-z]+))?/g,
        function (m, verb, obj, obj2, obj3) {
          var block = /^(charity|fund|funds|project|projects|campaign|society|organisation|organization|church|community|team|group|discussion|debate|conversation|meeting|effort|efforts|score|scores|well|being|work)$/;
          if (block.test(obj) || (obj2 && block.test(obj2)) ||
              (obj3 && block.test(obj3)))
            return m;
          var map = { contribute: "lead", contributes: "leads",
                      contributed: "led", contributing: "leading" };
          return map[verb] + " to " + obj +
            (obj2 ? " " + obj2 : "") + (obj3 ? " " + obj3 : "");
        })
      /* "transform" (d135 转换, "transform an active sentence into a
         passive one") and "convert" (d169 转换, "Convert the verb into
         a noun"; d159 "was converted into flats") fill the same
         into-slot, but typing one where the other is stored graded
         wrong. Only the bare term and the into-complement fold:
         "convert honestly" （换算， d180) and "converted to ..." stay
         distinct. */
      .replace(/^(convert|converts|converted|converting)$/g,
        function (m, verb) {
          var map = { convert: "transform", converts: "transforms",
                      converted: "transformed", converting: "transforming" };
          return map[verb];
        })
      .replace(/\b(convert|converts|converted|converting)\b(?=(?: [a-z]+){0,6} into\b)/g,
        function (m, verb) {
          var map = { convert: "transform", converts: "transforms",
                      converted: "transformed", converting: "transforming" };
          return map[verb];
        })
      /* "for example" (d71/d171) and "for instance" (d147/d168) are
         both taught terms for 例如 and both appear in
         back-translations / quiz fill; typing one where the other
         is stored graded wrong. Only the whole phrase folds, so
         bare "an example" / "an instance" stay distinct. */
      .replace(/\bfor instance\b/g, "for example")
      /* "although" is a taught term (d71/d143) stored in
         back-translations, the d71 translate and the d143 fill,
         but the equally standard conjunction "though" / "even
         though" in the same slot graded wrong. Only
         conjunction-position though folds (followed by its clause,
         or the bare fill answer): sentence-final adverb though
         ("I did not like the old one, though.", dictation) and
         "as though" (= as if) never fold. No lookbehind (older
         iOS Safari), so the preceding "as" is captured instead. */
      .replace(/\beven though\b/g, "although")
      .replace(/(^| )(as )?though(?= [a-z])/g,
        function (m, pre, as) { return as ? m : pre + "although"; })
      .replace(/^though$/, "although")
      /* "in contrast" (d111/d134/d147/d168) and "by contrast" (d171)
         are both taught for 相比之下 and both stored in sentences /
         back-translations, but typing one where the other is stored
         graded wrong. Only the adverbial folds: "in contrast to
         last year..." takes a complement "by contrast to" cannot
         take, so that form never folds and stays wrong. */
      .replace(/\bby contrast\b(?! to\b)/g, "in contrast")
      /* "due to" (d110/d139) and "owing to" (d113) are both taught
         for 由于 and the d110 pattern hint itself says 换 owing to
         同义， but typing one where the other is stored (d110
         back-translation "the flight was delayed due to bad
         weather") graded wrong. Only the prepositional use folds:
         after a be-verb (optional adverb) "was due to severe
         weather" (d139) is adjectival and "was owing to" does not
         work there, so that form never folds. No lookbehind (older
         iOS Safari), so the be-verb is captured instead. */
      .replace(/(^| )((?:is|are|was|were|be|been|being) (?:(?:[a-z]+ly|also|not) )?)?owing to\b/g,
        function (m, pre, be) { return be ? m : pre + "due to"; })
      /* "because of" (d84 pattern "He stopped playing because of an
         injury", d44 "delayed because of fog") is the same causal
         preposition as "due to" (d110/d139) before a noun, but
         typing one where the other is stored graded wrong. Unlike
         "owing to", predicative "was because of severe weather"
         and "is largely because of cheaper technology" are
         grammatical, so those fold too. Bare "because" (+ clause)
         and "thanks to" never fold. */
      .replace(/\bbecause of\b/g, "due to")
      /* "because" (d60 因为 "He stayed home because he was ill")
         and causal "since" (d113 因为；自从 "Since traffic is
         heavy, leave earlier", listening "Since both measures
         cost money, which comes first?") are the same causal
         conjunction, but typing one where the other is stored
         graded wrong. The present-tense clause folds, and so
         does the past causal clause the lessons store with
         because ("since he was ill", "since it had left early",
         "since she had lost her phone", "since the manager was
         ill", "since pollution was rising", "since the prints
         were small"). Temporal "since" never folds: + time
         point (d41/d61 "since 2020", "since June", d61 fill
         answer "since" before 2019), age/life-stage clauses
         ("since she was seven", "since he was young/a child",
         "since i was born"), "ever since" and the bare term
         stay distinct. */
      .replace(/\bsince\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset);
        var after = whole.slice(offset + m.length);
        if (/(?:^| )ever $/.test(before)) return m;
        if (/^ (?:i|you|he|she|it|we|they|there) (?:is|are|am|has|have|can|could|do|does|will|would)\b/.test(after))
          return "because";
        if (/^ (?:the|a|an|this|that|these|those|both|all|many|most|my|your|his|her|its|our|their) [a-z]+ (?:is|are|has|have|can|could|does|do|will|would|cost|costs|matter|matters|help|helps|work|works)\b/.test(after))
          return "because";
        if (/^ [a-z]+ (?:is|are|has|have|can|could|does)\b/.test(after))
          return "because";
        /* Past causal: pronoun + had + participle is only causal
           ("since it had left"); temporal uses the simple past. */
        if (/^ (?:i|you|he|she|it|we|they) had [a-z]+/.test(after))
          return "because";
        /* Pronoun + was/were + state, minus the age/life-stage
           complements that make it temporal. */
        var pm = after.match(/^ (i|you|he|she|it|we|they|there) (?:was|were) ([a-z]+)/);
        if (pm) {
          var comp = pm[2];
          var temporal = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|born|young|married|child|children|baby|babies|kid|kids|teenager|teenagers|student|students)$/.test(comp);
          if (/^ (?:i|you|he|she|we|they) (?:was|were) (?:at|in) (?:school|university|college|work|home)\b/.test(after))
            temporal = true;
          if (!temporal && pm[1] !== "it" && pm[1] !== "there" &&
              /^(?:small|little|old)$/.test(comp)) temporal = true;
          if (!temporal && (comp === "a" || comp === "an") &&
              /^ (?:i|you|he|she|we|they) (?:was|were) an? (?:child|baby|kid|teenager|student)\b/.test(after))
            temporal = true;
          if (!temporal) return "because";
          return m;
        }
        /* Determiner/bare noun subject + was/were/had ("since the
           manager was ill", "since pollution was rising"). */
        if (/^ (?:the|a|an|this|that|these|those|both|all|many|most|my|your|his|her|its|our|their) [a-z]+ (?:was|were|had)\b/.test(after))
          return "because";
        if (/^ [a-z]+ (?:was|were|had)\b/.test(after) &&
            !/^ (?:january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|last|yesterday)\b/.test(after))
          return "because";
        /* Lexical-verb causal clause: the lessons store because
           with plain verbs ("because they enjoy the habit" d69,
           "because it helps me relax" d96, "because you need a
           car" d114, "because I loved books" d60, "because the
           main road felt dangerous" d155), but only be/modal/had
           clauses folded, so the since form graded wrong. A
           present-perfect main clause is the temporal pattern
           ("I have lived here since I moved", "since she
           graduated"), so that never folds here. */
        if (!/\b(?:have|has) (?:been|[a-z]+(?:ed|en))\b/.test(whole)) {
          var irrPast = "(?:rose|fell|lost|left|felt|thought|knew|grew|became|began|brought|bought|caught|chose|drove|gave|got|kept|led|made|met|paid|ran|read|said|saw|sent|spent|stood|took|taught|told|understood|went|won|wrote|broke|built|held|meant|sold|sat|slept|spoke|wore)";
          if (new RegExp("^ (?:i|you|he|she|it|we|they) (?:[a-z]+(?:ed|s)|" + irrPast + "|enjoy|need|think|reduce|help|want|like|love|know|live|work|study|prefer|believe|agree|matter|cost)\\b").test(after))
            return "because";
          if (new RegExp("^ (?:the|a|an|this|that|these|those|both|all|many|most|my|your|his|her|its|our|their) [a-z]+(?: [a-z]+)? (?:[a-z]+ed|" + irrPast + ")\\b").test(after))
            return "because";
          if (new RegExp("^ [a-z]+ (?:[a-z]+(?:ed|s)|" + irrPast + ")\\b").test(after) &&
              !/^ (?:january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|last|yesterday|then|childhood)\b/.test(after))
            return "because";
        }
        return m;
      })
      /* "despite" (d71 "Despite the rain, the match continued",
         d156/d164 patterns, d71 fill answer) and "in spite of" are
         the same concessive preposition before a noun/gerund, but
         typing one where the other is stored graded wrong. The
         phrase is only ever this preposition, so it folds outright;
         bare "spite" and "in spite" without "of" stay distinct. */
      .replace(/\bin spite of\b/g, "despite")
      /* "consequently" (d110/d141) and "therefore" (d110/d171) are
         both taught for 因此 and the d110 pattern hint itself says
         换 therefore; "as a result" (d71/d90/d113/d147, 结果；因此)
         is stored the same way with a d113 hint saying 换
         consequently, but typing one where another is stored
         ("prices rose consequently demand fell") graded wrong.
         Only the adverbial folds: "as a result of an ageing
         population" takes a complement "therefore of" cannot take,
         so that form never folds. Clausal "hence" (d113, 因此） is
         the same connector ("Hence, we should walk more often",
         "hence, demand fell"), but its taught example is the noun
         fragment "hence the delay", where "therefore the delay"
         does not work: fold only when a clause follows, never a
         trailing noun fragment or a bare "hence". */
      .replace(/\bconsequently\b/g, "therefore")
      .replace(/\bas a result\b(?! of\b)/g, "therefore")
      .replace(/\bhence\b/g, function (m, offset, whole) {
        var rest = whole.slice(offset + m.length);
        var before = whole.slice(0, offset);
        if (!/^ [a-z]/.test(rest)) return m;
        if (/^ (?:the|a|an|this|that|his|her|their|my|your|its) [a-z]+(?: (?:in|on|of|for|to|with)(?: the)? [a-z]+)?$/.test(rest))
          return m;
        /* Dropped subject after "and" is still a clause even when
           one verb is all that follows ("studied hard and hence
           passed", d110 stored with therefore; consequently and
           as a result already fold there). */
        if (/^ [a-z]+$/.test(rest) && !/\band $/.test(before)) return m;
        return "therefore";
      })
      /* Causal "so" (d60 所以；因此 "It rained hard, so we stayed
         inside", "Summer is hot, so we swim in the river") is the
         same connector as therefore/consequently above, but typing
         one where the other is stored graded wrong. Only the
         clause-joining so folds: a subject (pronoun / determiner /
         possessive, never "that"), a noun subject before a modal
         ("so traffic may fall"), an imperative ("so do not just do
         more tests", "so never dwell") or a dropped subject after
         "and" ("studied hard and so passed") must follow. Degree
         so ("so hot that", "so many"), purpose "so that",
         agreement "so do I", "I think so" and the bare term stay
         distinct. */
      .replace(/\bso\b/g, function (m, offset, whole) {
        var rest = whole.slice(offset + m.length);
        var prev = whole.slice(0, offset);
        if (/^ (?:i|you|he|she|it|we|they|there)\b/.test(rest))
          return "therefore";
        if (/^ (?:the|this|these|those|my|your|his|her|its|our|their) [a-z]/.test(rest))
          return "therefore";
        if (/^ [a-z]+ (?:may|might|can|could|will|would|should|must)\b/.test(rest) &&
            !/^ (?:many|much|few|little|what) /.test(rest))
          return "therefore";
        if (/^ (?:do not|never)\b/.test(rest)) return "therefore";
        if (/\band $/.test(prev) && /^ [a-z]+ed\b/.test(rest))
          return "therefore";
        /* Noun-phrase subject + finite verb ("So, older people may
           feel excluded", "so demand for housing fell", "So, demand
           for elder care is rising" for stored as a result /
           consequently) is the same causal connector. Never after a
           be/seem/feel verb, where so is degree ("is so hot ..."),
           and degree quantifiers / purpose that / common degree
           adverbs never start the noun phrase. */
        if (!/(?:^| )(?:am|is|are|was|were|be|been|being|seems|seemed|feels|felt|looks|looked|gets|got|think|hope|say|says|said) $/.test(prev) &&
            /^ (?!that |many |much |few |little |very |too |fast |well |hard |quickly |slowly |easily |often |far |long |soon |early |late )[a-z]+(?: [a-z]+){0,3} (?:may|might|can|could|will|would|should|must|is|are|was|were|has|have|does|did|fell|rose|grew|became|went|came|took|left|began|[a-z]+ed)\b/.test(rest) &&
            !/^ [a-z]+ (?:that|than)\b/.test(rest))
          return "therefore";
        return m;
      })
      /* "however" (d71/d93/d147, 然而) and "nevertheless"
         (d111/d147/d171, 尽管如此；然而) are both taught contrast
         connectors, and the d111 pattern hint itself says 换 however
         while d147 says 用 however 换一个转折句, but typing one where
         the other is stored (d147 translate, d71/d171 fills, several
         back-translations) graded wrong. "nevertheless" is only ever
         the connector, so it folds to "however"; the degree sense of
         however ("however hard") is neither taught nor stored. */
      .replace(/\bnevertheless\b/g, "however")
      /* "furthermore" (d111/d134/d147, 此外；而且) and "moreover"
         (d147, 而且；此外) are taught in the same discourse-marker
         lesson, whose reading says "Furthermore and moreover add a
         second supporting point", but typing one where the other is
         stored graded wrong. "moreover" is only ever this connector,
         so it folds to "furthermore". */
      .replace(/\bmoreover\b/g, "furthermore")
      /* "additionally" is the same adverbial connector as
         furthermore/moreover/"in addition," but swapping it in
         graded wrong. It takes no complement, so a following clause
         word is required and "additionally to buses" never folds;
         bare "additionally" likewise stays distinct from the bare
         d147 fill answer "in addition". */
      .replace(/\badditionally\b(?! to\b)(?= [a-z])/g, "furthermore")
      /* Sentence-initial "generally" / "generally speaking" (stored
         "Generally speaking, I enjoy my job") is the same hedging
         adverbial as sentence-initial "In general," (d70/d168,
         总的来说；一般而言）, which already folds to "overall"
         below, but typing generally where in general is stored
         graded wrong. Fold initial generally to the same "overall":
         bare "generally" stays distinct from bare "in general",
         "generally terms" is not a phrase, and post-noun "society
         in general" is not rewritten. */
      .replace(/^generally speaking\b(?= [a-z])/g, "overall")
      .replace(/^generally\b(?! (?:terms|than)\b)(?= [a-z])/g, "overall")
      /* Adverbial "in addition," (d71/d171, 此外） is the same
         connector as "furthermore" (d111/d134/d147, taught together
         in d147): "In addition, we need more time" / "In addition,
         the scheme creates local jobs" graded the furthermore form
         wrong, and vice versa. Only the adverbial folds: "in
         addition to buses, the city has a metro" (d147) takes a
         complement "furthermore to buses" cannot take, and the bare
         d147 fill answer "in addition" (its prompt supplies "to
         buses") must not accept "furthermore" either, so a following
         clause word is required and "to" never folds. */
      .replace(/\bin addition\b(?! to\b)(?= [a-z])/g, "furthermore")
      /* Adverbial "Besides, ..." (d71, gloss 此外；而且） is the
         same connector ("Besides, it is cheap"), but the taught
         example is prepositional "Besides English, she speaks
         French" and readings use "besides testing/illness": fold
         only before a clause subject (pronoun / there), so
         "furthermore English" stays wrong and bare "besides"
         does not fold. */
      .replace(/\bbesides(?= (?:i|you|he|she|it|we|they|there)\b)/g,
        "furthermore")
      /* Same adverbial "Besides, ..." before a noun subject: d171
         stores "In addition, the scheme creates local jobs" and
         d134 "Furthermore, the policy would reduce costs", but the
         besides form graded wrong because only pronoun subjects
         folded above. Punctuation is stripped before this chain,
         so the clause is recognised by its shape instead:
         determiner + noun + auxiliary/modal, determiner + noun +
         a common third-person verb, or a bare plural subject +
         plural auxiliary. Prepositional "Besides English, she
         speaks French" matches none of these (English + she), so
         "furthermore English" stays wrong. */
      .replace(/\bbesides(?= (?:the|a|an|this|that|these|those|my|your|his|her|its|our|their) \w+ (?:is|are|was|were|has|have|had|will|would|can|could|should|must|may|might|creates|saves|helps|brings|gives|makes|shows|means|adds|provides|offers|allows|reduces|increases|improves|supports|encourages|requires|involves|includes|leads|causes|affects|changes|works|matters|exists|remains|seems|appears|becomes|gets|takes|needs|wants|looks|feels|sounds|\w+ed|rose|fell|grew|went|came|took|gave|made|said|saw|got|kept|left|brought|thought|taught|caught|bought|sold|told|found|held|stood|spoke|wrote|chose|drove|broke|began|ran|won|lost|paid|sent|built|spent|met|led|became|drew|knew|flew|threw|wore|froze|stole|woke|hid|blew)\b)/g,
        "furthermore")
      /* Same adverbial before a bare noun subject with a past-tense
         or base-form verb ("Besides, prices rose / rise",
         "Besides, demand fell"): only plural auxiliaries folded
         above, so the furthermore form graded wrong. The verb
         shape keeps prepositional "Besides English, she speaks
         French" / "Besides testing, it saves time" distinct. */
      .replace(/\bbesides(?= (?!the |a |an |this |that |these |those |my |your |his |her |its |our |their )\w+ (?:are|were|have|will|would|can|could|should|must|\w+ed|rose|fell|grew|went|came|took|gave|made|said|saw|got|kept|left|brought|thought|taught|caught|bought|sold|told|found|held|stood|spoke|wrote|chose|drove|broke|began|ran|won|lost|paid|sent|built|spent|met|led|became|drew|knew|flew|threw|wore|froze|stole|woke|hid|blew|rise|fall|increase|decrease|improve|grow|change|work|matter|exist|remain|seem|appear|become|get|take|need|want|look|feel|sound|create|save|help|bring|give|make|show|mean|add|provide|offer|allow|reduce|support|encourage|require|involve|include|lead|cause|affect|produce|develop|play|learn|study|live|speak|read|write|run|walk|eat|drink|travel|depend|belong|happen|occur|continue|start|begin|end|finish|open|close|move|stay|arrive|leave|return|wait|listen|watch|visit|join|meet|call|ask|answer|agree|believe|hope|wish|try|use)\b)/g,
        "furthermore")
      /* Prepositional "besides English" (d71) is exactly "in
         addition to English" (d147 "In addition to buses, the
         city has a metro"), but the swap graded wrong. Folded
         after the adverbial rules above so "in addition to the
         scheme creates..." can never reach "furthermore"; the
         bare d147 fill answer "in addition" (prompt supplies
         "to buses") is untouched. */
      .replace(/\bin addition to (?=\w)/g, "besides ")
      /* "rarely" (d39/d105/d145, 很少；难得) and "seldom"
         (d105/d145, same gloss) are the same frequency adverb, and
         the d105 pattern hint itself says 换 seldom, but typing one
         where the other is stored graded wrong. Both trigger the
         same inversion and take no complement, so "seldom" folds
         to "rarely"; "never"/"often" stay distinct. */
      .replace(/\bseldom\b/g, "rarely")
      /* The 在我看来 openers are taught as the same phrase: "in my
         opinion" (d72/d96), "from my point of view" (d72), "from my
         viewpoint" (d111, whose zh adds "/ perspective" and whose
         hint says 换 In my view 同义） and "in my view" (d162/d164),
         but typing one where another is stored (d111
         back-translation, d96/d164 translates) graded wrong. Only
         the exact "my" phrases fold: "from her perspective", a bare
         "viewpoint"/"opinion" and "sea view" stay distinct. */
      .replace(/\bfrom my (?:point of view|viewpoint|perspective)\b/g,
        "in my opinion")
      .replace(/\bin my view\b/g, "in my opinion")
      /* "personally" (d72 就个人而言 "Personally, I prefer tea",
         pattern "Personally, I am in favour of the plan") is taught
         in the same opinion lesson as "in my opinion" above and is
         the same clause-initial opinion opener, but swapping them
         graded wrong. Only the clause-initial opener folds: the
         bare term keeps its own gloss, and "personally speaking",
         medial "I personally think" and "take it personally"
         （当真/介意） never fold. */
      .replace(/^personally(?= (?!speaking\b)[a-z])/, "in my opinion")
      /* "similarly" and "likewise" are taught side by side in d114
         with the identical gloss 同样地 (examples "Similarly, online
         courses save travel time." / "She enjoys reading; likewise,
         her sister does."), but typing one where the other is stored
         graded wrong. Both are the same sentence adverb taking no
         complement, so "likewise" folds to "similarly"; "conversely"
         （相反地， same lesson) and "on the other hand" stay distinct. */
      .replace(/\blikewise\b/g, "similarly")
      /* "hardly" and "scarcely" are taught together in d105 and d145
         with the identical gloss 几乎不；刚……就 (examples "Hardly
         had I sat down when the phone rang." / "Scarcely had we sat
         down when the phone rang."), but typing one where the other
         is stored (d145 back-translation, example recall) graded
         wrong. Both are the same negative adverb with the same
         inversion, so "scarcely" folds to "hardly"; "barely"
         （几乎不；勉强， d105) is not folded: "barely passed" means
         just passed, the opposite of "hardly passed". */
      .replace(/\bscarcely\b/g, "hardly")
      /* In the inversion frame only, "barely" （几乎不；勉强， d105,
         taught beside hardly/scarcely) means the same as hardly:
         "Barely had I sat down when the phone rang." = 刚坐下就...,
         the d145 stored sentence. Typing barely there graded wrong.
         Only "barely had ... when" folds; "could barely hear" (only
         just able), "barely passed" (just passed), "barely anyone"
         and "barely had time" (no when-clause) stay distinct. */
      .replace(/\bbarely had\b(?=.*\bwhen\b)/g, "hardly had")
      /* Sentence-opening "overall" (d111/d147/d158/d164, 总的来说）
         and "in general" (d70/d168, same gloss) are the same
         summarising adverb, both stored sentence-initially (d111/
         d115 translates, d168 back-translation, d136/d158 fills),
         but typing one where the other is stored graded wrong.
         Only the opening adverb folds to "overall"; adjectival
         "the overall trend/layout" never becomes "in general"
         because that phrase only folds at the very start, and the
         guard keeps "in general trend" from matching it. */
      .replace(/^in general\b(?! (?:trend|layout|meaning|judgement)\b)/,
        "overall")
      /* "on balance" (d162, 总的来说；权衡之后， "On balance, the
         benefits seem more convincing" / "On balance, I am in
         favour of hybrid working") is the same sentence-opening
         summarising adverb as "overall" (d147/d158, 总的来说，
         "Overall, the advantages outweigh the disadvantages"),
         but typing one where the other is stored graded wrong.
         Only the opening adverb (or the bare term) folds; the
         noun "balance" （平衡， "need a good balance", "balance
         matters") and "on balance beam" stay distinct. */
      .replace(/^on balance(?= [a-z]|$)(?! beam\b)/, "overall")
      /* "check" (d51, 核实；检查 "Always check the news before you
         share it", "check the source/facts") and "verify" (d117/
         d152, 核实 "We verified the figures twice", "Verify each
         answer against the text") are the same confirm-it-is-true
         verb, but typing one where the other is stored graded
         wrong. Only that use folds: a verifiable object (news/
         source/facts/figures/answer/claim...), a that/whether/if/
         wh- clause, "verify before sharing", or bare/imperative
         verify. The other senses of "check" cannot take "verify"
         and stay distinct: "check in/out" (hotel), the noun
         "security check", and look-at uses ("check your phone",
         "check messages", "check the timetable"). */
      .replace(/\b(verify|verifies|verified|verifying)\b(?= (?:(?:the|a|an|this|that|these|those|each|every|all|any|my|your|his|her|its|our|their) (?:[a-z]+ )?(?:news|sources?|facts?|figures?|numbers?|answers?|information|details?|claims?|story|stories|identity|results?|data|evidence|records?|dates?|availability)|facts|figures|numbers|answers|details|claims|information|data|evidence|news|it|them|that|whether|if|who|what|when|where|how|before|against|carefully|twice|again|independently)\b)/g,
        function (m, verb) {
          return { verify: "check", verifies: "checks",
            verified: "checked", verifying: "checking" }[verb];
        })
      .replace(/^verify$/, "check")
      .replace(/\b(always|please|to|must|should|can|could|will|would) verify$/,
        "$1 check")
      .replace(/\b(was|were|is|are|be|been|being) verified$/,
        "$1 checked")
      /* "review" (d60/d100, 复习；回顾 "Review old words every
         week", quiz fill answer review) and "revise" (d140
         复习；修订 "Revise a little every day", d179 复习 "Revise
         your error log rather than new materials", back-translation
         "revise my error log") are the same study verb, but typing
         one where the other is stored graded wrong. Only the study
         sense folds: a study object (words/notes/error log/topics/
         chunks/questions), "what we learned", an intransitive
         study adverbial (a little/more/longer/every day/for the
         test), or sentence-final/bare revise. Revising a document/
         text/plan (d103 修订 "The document is being revised now"),
         a revised version, and the noun "revision" stay distinct. */
      .replace(/\b(revise|revises|revised|revising)\b(?= (?:(?:(?:the|a|an|this|that|these|those|each|every|all|my|your|his|her|its|our|their|old) )?(?:[a-z]+ )?(?:words?|notes?|log|topics?|chunks?|vocabulary|grammar|questions?|group)|what|a little|more|longer|every|daily|regularly|tonight|today|tomorrow|before|after|at home|for (?:the |an |a )?(?:test|exam)|and|then|rather)\b)/g,
        function (m, verb) {
          return { revise: "review", revises: "reviews",
            revised: "reviewed", revising: "reviewing" }[verb];
        })
      .replace(/\brevise$/, "review")
      /* "approximately" (d109/d134/d175, 大约） and "roughly"
         (d115, 大约；粗略地） are paired in the d115 reading itself
         ("Words like roughly and approximately help when figures
         are not exact"), and the d115 quiz already accepts both,
         but example recall graded one wrong where the other is
         stored ("Approximately 200 people attended" d109,
         "Roughly half the students passed" d115). Only the
         quantity use folds: roughly before a figure/half, or a
         bare "roughly" answer; "count roughly as you write"
         (d175, 粗略地数） keeps its manner sense and does not
         become "approximately". */
      .replace(/\broughly(?= (?:\d|half\b|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b|eleven\b|twelve\b|twenty\b|thirty\b|forty\b|fifty\b|sixty\b|seventy\b|eighty\b|ninety\b|hundred\b|thousand\b|million\b))/g,
        "approximately")
      .replace(/^roughly$/, "approximately")
      /* "recently" and "lately" are taught side by side in d61
         （最近/近来， both with the present perfect: "I have been
         sleeping badly recently", "Have you been working late
         lately?") and "lately" returns in d166 glossed 最近 with
         "Lately, I have been learning to swim", but typing one
         where the other is stored graded wrong. "late" （迟到）
         is a different word and never folds. */
      .replace(/\blately\b/g, "recently")
      /* "previously" (d102, 以前；先前 "He had previously lived near
         the sea") and "formerly" (d159, 以前；原先 "The site was
         formerly a factory") are the same past-time adverb, and each
         swaps into the other's stored example, but typing one where
         the other is stored graded wrong. "former" (the former =
         前者） and adjectival "previous" are different words and
         never fold. */
      .replace(/\bformerly\b/g, "previously")
      /* "now" (d10, 现在 "I am busy now, call me later", "I am
         studying English now") and "currently" (d102, 目前；现在
         "She is currently working in another city", "Currently I
         can only order coffee") are the same present-time adverb
         inside a clause, but typing one where the other is stored
         graded wrong. Only the in-clause adverb folds: the bare
         terms keep their own gloss, and the fixed phrases "right
         now", "just now", "from now on", "until/by now", "now
         that" and "now and then" cannot take "currently", so a
         "currently" in those slots never folds. */
      .replace(/\bcurrently\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset);
        var after = whole.slice(offset + m.length);
        if (!before && !after) return m;
        if (/(?:^| )(?:right|just|from|until|by) $/.test(before))
          return m;
        if (/^ (?:that|and then)\b/.test(after)) return m;
        return "now";
      })
      /* "nowadays" (d69, 如今 "Nowadays, people shop online") and
         "currently" (d102, 目前；现在 "Currently I can only order
         coffee") are the same present-time adverb at the edges of
         a clause, but typing one where the other is stored graded
         wrong. Only clause-initial/final "nowadays" folds: mid-
         clause "She is currently working in another city" cannot
         take "nowadays", and the bare words keep their own gloss
         （如今 vs 目前）, so neither of those folds. Clause-edge
         "nowadays" lands on "now" (the same canon form in-clause
         "currently" folds to above), so all three present-time
         adverbs agree at clause edges. */
      /* "these days" (d110 listening "Why are so many students
         stressed these days?", zh 现在） is the same present-time
         adverb as "nowadays" above, but swapping them graded
         wrong. Only the adverbial use folds onto "nowadays" (the
         clause-edge folds below then land it on "now" like
         nowadays itself): "one of these days" （总有一天）, "in/
         during/all these days", subject "these days are..." and
         the bare phrase stay distinct. */
      .replace(/\bthese days\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset);
        var after = whole.slice(offset + m.length);
        if (!before && !after) return m;
        if (/(?:^| )(?:of|in|during|all) $/.test(before)) return m;
        if (/^ (?:are|were|seem|seems|feel|feels|have|has|bring|brings|of)\b/
          .test(after) && !before) return m;
        return "nowadays";
      })
      .replace(/^nowadays(?= [a-z])/, "now")
      .replace(/ nowadays$/, " now")
      /* "at the moment" (d103 "The bridge is being repaired at
         the moment", whose substitution hint itself swaps in
         "now"; d176 "Where do you live at the moment?" 目前） is
         the same present-time adverb as now/currently above, but
         swapping them graded wrong. Only the in-clause phrase
         folds to "now": the bare term keeps its own gloss, and
         noun uses "at the moment of/when ..." （在…的那一刻）
         never fold. */
      .replace(/\bat the moment\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset);
        var after = whole.slice(offset + m.length);
        if (!before && !after) return m;
        if (/^ (?:of|when)\b/.test(after)) return m;
        return "now";
      })
      /* "finally" (d60/d71/d93/d160, 最后；终于 "Finally, they
         reached the top of the mountain") and "in the end"
         (d60/d167, 最后；最终 "In the end, everything worked out
         well") are the same clause-edge adverb, but typing one
         where the other is stored graded wrong. Only the
         clause-initial/final phrase folds; the bare terms keep
         their own gloss nuance and stay distinct. */
      .replace(/^in the end(?= [a-z])/, "finally")
      .replace(/ in the end$/, " finally")
      /* "eventually" (d167, 最终；终于 "Eventually, after weeks of
         practice, I succeeded", back-translation "...eventually I
         could swim a full lap", medial "eventually persuaded /
         released eventually") is the same outcome adverb, but
         typing finally/in the end where it is stored (or it where
         they are) graded wrong. Only the in-clause adverb folds
         (initial/medial/final); the bare term stays distinct. */
      .replace(/^eventually(?= [a-z])/, "finally")
      .replace(/ eventually(?= [a-z])/g, " finally")
      .replace(/ eventually$/, " finally")
      /* "ultimately" (d161, 归根结底；最终 "Ultimately, balance
         matters more than abolition") is the same outcome adverb
         as finally/eventually/in the end above, but typing one
         where another is stored graded wrong. Only the in-clause
         adverb folds (initial/medial/final); the bare term keeps
         its 归根结底 nuance and stays distinct. */
      .replace(/^ultimately(?= [a-z])/, "finally")
      .replace(/ ultimately(?= [a-z])/g, " finally")
      .replace(/ ultimately$/, " finally")
      /* "at last" (d67 reading "Last year he decided to learn at
         last", zh 终于； d133 "...and, at last, pressed send") is
         the same outcome adverb as finally/eventually above, but
         swapping them graded wrong. Only the in-clause adverb
         folds (initial/medial/final): the bare phrase, "at last
         week's meeting" (at + last week's...), "at last count"
         （据最新统计） and the firstly/secondly sequence frame
         (where finally means lastly, not at last) stay distinct. */
      .replace(/\bat last\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset);
        var after = whole.slice(offset + m.length);
        if (!before && !after) return m;
        if (/^ (?:count|week|month|year|night|time|meeting|train|bus|day)\b/
          .test(after)) return m;
        if (/\b(?:firstly|secondly|1st|2nd)\b/.test(whole)) return m;
        return "finally";
      })
      /* "now and then" (d166, 偶尔 "I play badminton now and then
         with colleagues") and "occasionally" (d176 example "It is
         fine to self-correct occasionally", 偶尔） are the same
         frequency adverb, but swapping them graded wrong. Only
         the in-clause adverb folds (initial/medial/final, incl.
         "every now and then"); the bare terms and the more
         frequent "sometimes" stay distinct. */
      .replace(/^occasionally(?= [a-z])/, "now and then")
      .replace(/ occasionally(?= [a-z])/g, " now and then")
      .replace(/ occasionally$/, " now and then")
      .replace(/^every now and then(?= [a-z])/, "now and then")
      .replace(/ every now and then(?= [a-z])/g, " now and then")
      .replace(/ every now and then$/, " now and then")
      /* "difference" (d114, 差异 "The main difference is the cost")
         and "contrast" (d114/d158, 对比；差异 "The contrast between
         rich and poor is stark", "The contrast between the two
         years is striking") name the same gap in the "X between A
         and B" frame, but typing one where the other is stored
         graded wrong. Only that frame folds (singular/plural);
         the bare terms, "the main difference is..." (no between)
         and the discourse marker "in/by contrast" stay distinct. */
      .replace(/\bcontrasts(?= between\b)/g, "differences")
      .replace(/\bcontrast(?= between\b)/g, "difference")
      /* "figure" (d115/d158, 数字；数据 "The figure rose to 2
         million", "The figure for 2020 is the highest in the
         table", "both figures rose") and "number" (d94, 数字；号码
         "The number remained stable for five years") name the same
         statistic, but typing one where the other is stored graded
         wrong. Only the statistical use folds onto "number": a
         trend verb (rose/peaked/remained...), "figure(s) for
         <year/group>", highest/lowest/exact/sales figures, or a
         verify/check/give object. The bare terms, phone/wrong/
         page/question number, "a number of factors", "the number
         of visitors", "figure out" and a person "the figure is
         tall" cannot swap and stay distinct. */
      .replace(/\b(figures?)(?= (?:rose|risen|fell|fallen|peaked|remained|remains|remain|stayed|stays|stay|increased|decreased|declined|grew|dropped|shows?|showed|indicates?|indicated|demonstrates?|demonstrated|illustrates?|illustrated|suggests?|suggested|supports?|(?:has|have|had) (?:shown|demonstrated|indicated|illustrated))\b)/g,
        function (m) { return m === "figures" ? "numbers" : "number"; })
      .replace(/\b(figures?)(?= (?:is|are|was|were) (?:the|not|higher|lower|\d))/g,
        function (m) { return m === "figures" ? "numbers" : "number"; })
      .replace(/\b(figures?)(?= for (?:\d|each\b|a\b|b\b|the\b|this\b|that\b|nineteen\b|twenty\b|two\b))/g,
        function (m) { return m === "figures" ? "numbers" : "number"; })
      .replace(/\b(highest|lowest|exact|sales) (figures?)\b/g,
        function (m, adj, noun) {
          return adj + " " + (noun === "figures" ? "numbers" : "number");
        })
      .replace(/\b(verified|verify|check|checked|checking|gives|give|given) (the )?(figures?)\b/g,
        function (m, verb, the, noun) {
          return verb + " " + (the || "") +
            (noun === "figures" ? "numbers" : "number");
        })
      /* "proportion" (比例 "A large proportion of students work
         part-time", "The proportion was only 40% last year",
         "Housing accounted for the largest proportion, at 40%")
         and "percentage" (百分比 "The percentage of women rose to
         45%", "A high percentage of students own laptops") name
         the same share in chart language, but typing one where the
         other is stored graded wrong. Only the share frames fold
         percentage onto proportion: size adjective + percentage,
         percentage of <group>, what percentage, or the percentage
         with a trend/copula verb. The bare terms and "percentage
         point(s)" cannot swap and stay distinct. */
      .replace(/\b(large|big|high|low|small|higher|lower|larger|smaller|great|greater|greatest|largest|smallest|highest|lowest|significant|substantial|considerable|moderate|tiny|growing|increasing|same) (percentages?)\b/g,
        function (m, adj, noun) {
          return adj + " " + (noun === "percentages" ? "proportions" : "proportion");
        })
      .replace(/\b(percentages?)(?= of\b)/g,
        function (m) { return m === "percentages" ? "proportions" : "proportion"; })
      .replace(/\bwhat (percentages?)\b/g,
        function (m, noun) {
          return "what " + (noun === "percentages" ? "proportions" : "proportion");
        })
      .replace(/\b(percentages?)(?= (?:rose|risen|fell|fallen|remained|remains|remain|stayed|stays|stay|increased|decreased|declined|grew|dropped|doubled|halved|is|are|was|were)\b)/g,
        function (m) { return m === "percentages" ? "proportions" : "proportion"; })
      /* "author" (d95 作者 "What does the author want to say?",
         d63 "written by a young author", d136 "According to the
         author...") and "writer" (d14 作家 "She is a writer of
         children's books", d138 "The writer's attitude to the
         plan...", d155 "the writer's view") name the same person
         in reading/writing sentences, but typing one where the
         other is stored graded wrong. Only the in-clause noun
         folds writer(s) onto author(s), with the a/an flip
         ("a writer" = "an author"); the bare terms keep their
         gloss nuance （作家 vs 作者） and stay distinct, and
         compounds like "screenwriter" never match. */
      .replace(/\ba writer\b/g, "an author")
      .replace(/\bwriters?\b/g, function (m, offset, whole) {
        if (!whole.slice(0, offset).trim() &&
            !whole.slice(offset + m.length).trim()) return m;
        return m === "writers" ? "authors" : "author";
      })
      /* "motive" (d106 动机 "His motive for leaving remains
         unclear") and "motivation" (d118 动机；动力） name the
         same reason-for-acting in motive frames, but typing one
         where the other is stored graded wrong. Only those
         frames fold motive(s) onto motivation(s): motive
         for/behind/to do, and possessive/the/main/real/true/
         hidden/ulterior/strong motive clause-final or before
         is/was/are/were/remains/seems. The 动力 sense cannot
         swap ("Motivation falls/tends to fall when goals are
         unclear", "Motivation alone is unreliable", "reduce
         motivation over time"), and the bare terms keep their
         gloss nuance and stay distinct. */
      .replace(/\b(motives?)(?= (?:for|behind)\b| to [a-z])/g,
        function (m) { return m === "motives" ? "motivations" : "motivation"; })
      .replace(/\b(my|your|his|her|their|our|the|main|real|true|hidden|ulterior|strong) (motives?)(?=$| (?:is|was|are|were|remains|seems)\b)/g,
        function (m, det, noun) {
          return det + " " + (noun === "motives" ? "motivations" : "motivation");
        })
      /* "community" (d83 社区 "Our community helps old people",
         "Welcome to our community", "the community feels closer")
         and "neighbourhood" (d166 街区；社区 "My neighbourhood is
         quiet but convenient", "in every neighbourhood", "protect
         our neighbourhood together") name the same local area in
         determiner frames, but typing one where the other is
         stored graded wrong. Only those frames fold neighbourhood
         (already spelling-canonicalised to neighborhood) onto
         community: possessive/the/this/that/every/each/whole/local
         + noun, and a/an + new/quiet/small/safe/friendly + noun.
         Fixed compounds stay distinct (community service/gardens/
         design, wider community), "from the community" (society,
         prison) never folds, and the bare terms keep their gloss
         nuance. */
      .replace(/\b(my|your|his|her|their|our|the|this|that|every|each|whole|local) (neighborhoods?|communities|community)\b(?! (?:service|services|gardens|design)\b)/g,
        function (m, det, noun, offset, whole) {
          var before = whole.slice(0, offset).trim().split(" ");
          if (before[before.length - 1] === "from") return m;
          var plural = /s$/.test(noun) && noun !== "community";
          return det + " " + (plural ? "communities" : "community");
        })
      .replace(/\b(a|an) (new|quiet|small|safe|friendly) (neighborhood|community)\b(?! (?:service|services|gardens|design)\b)/g,
        "$1 $2 community")
      /* "tradition" (d54/d79/d130 传统 "Making dumplings is a
         family tradition", "The festival is a tradition that
         brings neighbours together") and "custom" (d79 风俗；习惯
         "It is a custom to give gifts at weddings", d130 习俗
         "It is a custom to remove shoes before entering the
         house") name the same handed-down practice in these
         frames, but swapping them graded wrong. Only the
         tradition frames fold custom(s) onto tradition(s):
         family/local/national/old/long/ancient/annual/cultural/
         religious/wedding + custom(s), and determiner + custom
         before to/of/that/which. The bare terms, customs as
         border control (customs officer/duty), custom-made
         goods, and a personal good/healthy habit stay distinct. */
      .replace(/\b(family|local|national|old|long|ancient|annual|cultural|religious|wedding) (customs?)\b/g,
        function (m, adj, noun) {
          return adj + " " + (noun === "customs" ? "traditions" : "tradition");
        })
      .replace(/\b(a|an|the|this|that) (customs?)(?= (?:to|of|that|which)\b)/g,
        function (m, det, noun) {
          return det + " " + (noun === "customs" ? "traditions" : "tradition");
        })
      /* "journey" (d44/d79 旅程 "Have a safe journey home", "The
         journey took three days by train", d102 "after the long
         journey") and "trip" (d31 "We planned a short trip for
         May", d32 "How was your trip?", d79 "How was your trip to
         the old town?") name the same travel in noun frames, but
         swapping them graded wrong. Only those frames fold
         trip(s) onto journey(s): determiner/possessive + optional
         travel adjective + trip(s), and short/long/shorter/
         longer/unnecessary/daily/regular/frequent + trips. The
         bare terms, fixed field/day/school/business/round trips,
         the verb trip (trip over), and journey times stay
         distinct. */
      .replace(/\b(a|an|the|this|that|my|your|his|her|their|our) ((?:(?:short|long|safe|memorable|pleasant|wonderful|great|good|bad|tiring|exhausting|exciting|amazing|fantastic|lovely|nice|happy|relaxing|interesting|unforgettable|special|whole|entire|recent|last|next|first) )*)(trips?)\b/g,
        function (m, det, adjs, noun) {
          return det + " " + adjs +
            (noun === "trips" ? "journeys" : "journey");
        })
      .replace(/\b(short|long|shorter|longer|unnecessary|daily|regular|frequent) (trips)\b/g,
        "$1 journeys")
      /* "advantage" (d72/d164 优点；优势 "One advantage is the low
         price", "A clear advantage of online courses is
         flexibility", "the advantages outweigh the disadvantages")
         and "merit" (d162 优点；价值 "Each side of the debate has
         some merit", "both sides have merit") are the same noun in
         these frames, but swapping them graded wrong. Only noun
         frames fold merit onto advantage: determiner/adjective +
         merit before is/are/of/outweigh/appear/and, have/has +
         (some) merit, weigh merits against. The verb ("this idea
         merits attention"), idioms ("take advantage of", "an
         advantage over rivals", "judged on merit", "merit badge")
         and the bare terms stay distinct. */
      .replace(/\ba (merits?)(?= (?:is|are|was|were|of|outweigh|outweighs|appear|appears|and)\b|$)/g,
        function (m, noun) {
          return "an " + (noun === "merits" ? "advantages" : "advantage");
        })
      .replace(/\b(one|an|the|this|that|clear|main|major|key|real|great|big|significant|obvious) (merits?)(?= (?:is|are|was|were|of|outweigh|outweighs|appear|appears|and)\b|$)/g,
        function (m, det, noun) {
          return det + " " + (noun === "merits" ? "advantages" : "advantage");
        })
      .replace(/\b(have|has|had) (some |any )?(merits?)\b/g,
        function (m, verb, quant, noun) {
          return verb + " " + (quant || "") +
            (noun === "merits" ? "advantages" : "advantage");
        })
      .replace(/\bweigh merits(?= against\b)/g, "weigh advantages")
      .replace(/^merits(?= and (?:disadvantages|drawbacks)\b)/,
        "advantages")
      /* "consequence" (d101 后果 "Every decision has
         consequences") and "implication" (d142/d165 影响；后果
         "The policy has implications for small businesses", "One
         implication is greater pressure on pensions") are the same
         noun in result frames, but swapping them graded wrong.
         Only those frames fold implication onto consequence:
         determiner/adjective + implication before
         is/are/was/were/could/would/will/for, have/has/had +
         implication, there be + implications, implications for.
         Idioms ("by implication", "in consequence"), "face the
         consequences" and the bare terms stay distinct. */
      .replace(/\ban (implications?)(?= (?:is|are|was|were|could|would|will|for)\b|$)/g,
        function (m, noun) {
          return "a " + (noun === "implications" ? "consequences" : "consequence");
        })
      .replace(/\b(one|the|this|that|main|major|key|real|serious|important|significant|negative|positive) (implications?)(?= (?:is|are|was|were|could|would|will|for)\b|$)/g,
        function (m, det, noun) {
          return det + " " + (noun === "implications" ? "consequences" : "consequence");
        })
      .replace(/\b(has|have|had) (implications?)\b/g,
        function (m, verb, noun) {
          return verb + " " + (noun === "implications" ? "consequences" : "consequence");
        })
      .replace(/\bthere (will be|are|were|is|was) (implications?)\b/g,
        function (m, verb, noun) {
          return "there " + verb + " " + (noun === "implications" ? "consequences" : "consequence");
        })
      .replace(/\bimplications(?= for\b)/g, "consequences")
      /* "cause" (d90/d110 原因 "Smoking is a major cause of
         disease") and "reason" (d93 原因 "Give a reason for your
         opinion") are the same noun in explanation frames, but
         swapping them (with of/for swapped too) graded wrong.
         Only determiner/adjective + reason for (not death) folds
         onto cause of: "the main reason for traffic", "a major
         reason for disease", "several reasons for pollution".
         "Give a reason for...", "the reason why...", "for this
         reason", "reason for death", the verb cause and the bare
         terms stay distinct. */
      .replace(/\b(one|the|this|that|main|major|key|real|several|many|two|three|common|important) (reasons?) for (?!(?:death|deaths)\b)/g,
        function (m, det, noun) {
          return det + " " + (noun === "reasons" ? "causes" : "cause") + " of ";
        })
      /* "subject" (d78 科目；主题) and "topic" (d93 主题；话题
         "Choose a topic you know well") are the same noun in
         theme frames, but swapping them graded wrong. Only the
         theme use folds onto topic: choose/pick/change/discuss
         + determiner + subject, determiner + subject of,
         main/central subject of/is/was, on the subject of.
         The school-subject sense ("my favourite subject", "a
         school subject"), "subject to change", "subject matter"
         and the bare terms stay distinct. */
      .replace(/\b(choose|choosing|chose|pick|picking|picked|select|selecting|selected|change|changing|changed|discuss|discussing|discussed) (a|the|this|that|another|new) subject\b/g,
        "$1 $2 topic")
      .replace(/\b(the|this|that|a|an|one|each) subject of\b/g, "$1 topic of")
      .replace(/\b(main|central) subject (of|is|was)\b/g, "$1 topic $2")
      .replace(/\bon the subject of\b/g, "on the topic of")
      /* "advantage" (d164 优点；优势 "A clear advantage of online
         courses is flexibility") and "strength" (d140 优势 "Build
         on a strength while you repair a weakness") are the same
         noun in the plus-point sense, but swapping them graded
         wrong. Only that sense folds onto advantage: a/an strength
         (article adjusted), determiner/adjective + strength of/is/
         was, key/main/major/clear strength, strengths of/are/were
         and strengths and weaknesses. Physical strength ("great
         physical strength", "strength training"), the idiom "take
         advantage of" and the bare terms stay distinct. */
      .replace(/\bstrengths and weaknesses\b/g,
        "advantages and disadvantages")
      .replace(/\ba strength\b/g, "an advantage")
      .replace(/\b(the|this|that|one|another|main|clear|major|key|biggest|greatest) strength (of|is|was)\b/g,
        "$1 advantage $2")
      .replace(/\b(key|main|major|clear) strength\b/g, "$1 advantage")
      .replace(/\bstrengths (of|are|were)\b/g, "advantages $1")
      /* "in fact" (d71, 事实上 "In fact, the shop closes early",
         reading "In fact, it was the best picnic") and "actually"
         (d96, 其实；实际上 "Actually, I prefer tea to coffee") are
         the same truth adverb in a clause, but typing one where
         the other is stored graded wrong. Only the in-clause
         adverb folds (initial/medial/final); the bare terms keep
         their own gloss nuance and stay distinct. */
      .replace(/^in fact(?= [a-z])/, "actually")
      .replace(/ in fact(?= [a-z])/g, " actually")
      .replace(/ in fact$/, " actually")
      /* "often" (d24/d39, 经常 "He often visits his grandma") and
         "frequently" (d168 example "Young people tend to change
         jobs more frequently") are the same frequency adverb in a
         clause, but typing one where the other is stored graded
         wrong. Only the in-clause adverb folds
         (initial/medial/final, including "more frequently"); the
         bare target word stays distinct. */
      .replace(/^frequently(?= [a-z])/, "often")
      .replace(/ frequently(?= [a-z])/g, " often")
      .replace(/ frequently$/, " often")
      /* "fast" the adverb (d22 快的；快地 "The horse runs fast",
         "Children learn fast", "Prices are rising fast", "we forget
         very fast") and "quickly" (d39/d95 快速地 "She finished her
         work quickly", "Read quickly the first time") are the same
         speed adverb in a clause, but typing one where the other is
         stored graded wrong. Only in-clause "quickly" folds to
         "fast": adjectival fast cannot take quickly, so "quickly
         food/progress" (before a noun) and predicate "the subway is
         quickly" stay wrong, and the bare terms stay distinct. */
      .replace(/\b(is|are|was|were|be|been|being|seems|seemed|feels|felt|a|an|the) (very|too|so) quickly\b/g,
        "$1 $2 quicklyadj")
      .replace(/^quickly(?= [a-z])(?! (?:food|progress|pace|growth|lane|track|car|horse|train|bus|internet|connection|service|delivery|learner|reader|worker)\b)/, "fast")
      .replace(/([a-z]+) quickly\b(?! (?:food|progress|pace|growth|lane|track|car|horse|train|bus|internet|connection|service|delivery|learner|reader|worker)\b)/g,
        function (m, prev) {
          return /^(?:is|are|was|were|be|been|being|seems|seemed|feels|felt|a|an|the)$/.test(prev)
            ? m : prev + " fast";
        })
      .replace(/quicklyadj/g, "quickly")
      /* "free" (d26/d37, 有空的 "Are you free on Sunday?", "Call me
         if you are free tonight") and "available" (d58/d91, 有空的
         "Is Dr Lee available this afternoon?", "I am available on
         Monday morning") are the same person-is-free predicate, but
         typing one where the other is stored graded wrong. Only a
         person subject (pronoun or titled name) with a be-verb
         folds: price "walking is free / free ticket", "feel free",
         "free time/of charge" and thing-availability "tickets are
         available" cannot swap; bare terms stay distinct. */
      .replace(/\b(i|you|he|she|we|they) (am|is|are|was|were)( not)? available\b/g, "$1 $2$3 free")
      .replace(/\b(i'm|you're|he's|she's|we're|they're)( not)? available\b/g, "$1$2 free")
      .replace(/\b(i|you|he|she|we|they) (isn't|aren't|wasn't|weren't) available\b/g, "$1 $2 free")
      .replace(/\b(dr|mr|mrs|ms|miss) ([a-z]+) (is|was)( not)? available\b/g, "$1 $2 $3$4 free")
      .replace(/\b(am|is|are|was|were|isn't|aren't|wasn't|weren't) (i|you|he|she|we|they) available\b/g, "$1 $2 free")
      .replace(/\b(is|was|isn't|wasn't) (dr|mr|mrs|ms|miss) ([a-z]+) available\b/g, "$1 $2 $3 free")
      /* "answer" (d13 答案；回答, d47 "We answer customers'
         questions every day", d104/d108 "refused to answer the
         question" / "answered ten questions") and "reply"
         (d58/d65/d91 回复/回答 "She replied to my message
         quickly", "He replied that he agreed", "Please reply
         before Friday", back-translation "reply soon") are the
         same respond verb, but typing one where the other is
         stored graded wrong. Only the verb folds: "reply to X"
         is "answer X" (the to drops), and reply before a
         that-clause or a time/manner adverbial is answer there.
         The noun ("your answer", "check your answer", "waited
         for a reply"), the bare terms, "answer for harmful
         decisions" （负责） and phone "didn't answer" cannot
         swap and stay distinct; ungrammatical "reply customers'
         questions" (no to) never folds either. */
      .replace(/\b(reply|replies|replied|replying) to\b/g,
        function (m, verb) {
          return { reply: "answer", replies: "answers",
            replied: "answered", replying: "answering" }[verb];
        })
      .replace(/\b(reply|replies|replied|replying)(?= (?:that|before|soon|quickly|immediately|today|tonight|tomorrow|now|politely|briefly|in writing|by)\b)/g,
        function (m, verb) {
          return { reply: "answer", replies: "answers",
            replied: "answered", replying: "answering" }[verb];
        })
      .replace(/\b(did|do|does) (i|you|he|she|we|they) reply$/g,
        "$1 $2 answer")
      .replace(/\b(please|can|could|will|would|must|should|to) reply$/g,
        "$1 answer")
      .replace(/\b(i|you|he|she|we|they) (replied|replies)$/g,
        function (m, subj, verb) {
          return subj + " " + (verb === "replied" ? "answered" : "answers");
        })
      /* "suggest" (d138/d139 表明 "The data suggest a link",
         "Studies suggest that sleep improves memory", quiz
         d140/d141 "The evidence suggests that..."), "indicate"
         (d141 表明；指示 "The figures indicate a slow
         recovery", d139 vocab "evidence indicates"),
         "demonstrate" (d134 表明；证明 "The results
         demonstrate a clear link between sleep and memory") and
         evidence-subject "show"/"illustrate" (d115 "The chart
         shows how spending changed", d117 "The survey showed
         bias", d135 stored answer "Research shows that sleep
         matters whereas...") are the same 表明 verb after an
         evidence-like subject, but typing one where another is
         stored graded wrong. Only that use folds onto suggest:
         person "suggested leaving / suggested that we leave"
         （建议， d65/d104), "suggest solutions" (d137), physical
         show ("museum shows old things", "show your boarding
         pass", "channel shows the news", "guide showed us the
         castle"), person demonstrate/illustrate ("use examples
         to illustrate your points" d112), the bare terms and
         direction "the sign indicates the exit" （指示） cannot
         swap and stay distinct. */
      .replace(/\b(evidence|data|results|figures|studies|research|trend|source|letter|analysis|findings|statistics|numbers|number|report|chart|charts|graph|graphs|table|tables|diagram|survey|surveys|experiment|experiments|case)( however)? (indicates|indicate|indicated|indicating|demonstrates|demonstrate|demonstrated|demonstrating|shows|show|showed|showing|illustrates|illustrate|illustrated|illustrating)\b/g,
        function (m, subj, however, verb) {
          return subj + (however || "") + " " +
            { indicates: "suggests", indicate: "suggest",
              indicated: "suggested", indicating: "suggesting",
              demonstrates: "suggests", demonstrate: "suggest",
              demonstrated: "suggested", demonstrating: "suggesting",
              shows: "suggests", show: "suggest",
              showed: "suggested", showing: "suggesting",
              illustrates: "suggests", illustrate: "suggest",
              illustrated: "suggested", illustrating: "suggesting" }[verb];
        })
      .replace(/\b(evidence|data|results|figures|figure|numbers|number|studies|research|findings|statistics|report|chart|graph|table|survey|experiment) (has|have|had) (shown|demonstrated|indicated|illustrated)\b/g,
        "$1 $2 suggested")
      .replace(/\b(word|phrase) ([a-z]+) (indicates|indicated|demonstrates|demonstrated|shows|showed)\b/g,
        function (m, subj, adj, verb) {
          return subj + " " + adj + " " +
            (/(?:indicates|demonstrates|shows)$/.test(verb)
              ? "suggests" : "suggested");
        })
      .replace(/\bit (indicates|indicated|demonstrates|demonstrated|shows|showed) (?:that )?(?=(?:that |(?:he|she|it|they|we|you|i|there) |(?:the|a|an|this|these|those|my|your|his|her|its|our|their|every|each|all|many|most|some|no) [a-z]+ (?:is|are|was|were|has|have|had|will|would|can|could|may|might|should|must|[a-z]+s|[a-z]+ed)\b|(?:[a-z]+[a-rt-z]s|sleep|change|education|homework|traffic|pollution|technology|exercise|reading|smoking|work|time|money|health|life|music|english|research|evidence|data|information|progress|success|failure|growth|demand|access|support|pressure|stress|crime|poverty|inequality|unemployment|inflation|development|behaviour|behavior) ))/g,
        function (m, verb) {
          return "it " + (/(?:indicates|demonstrates|shows)$/.test(verb)
            ? "suggests" : "suggested") + " that ";
        })
      .replace(/\bit (has|have|had) (shown|demonstrated|indicated) that\b/g,
        "it $1 suggested that")
      .replace(/\b(what|how) (do|does|did) the (evidence|data|research|chart|graph|table|diagram|survey|report|figures|figure|numbers|number) (?:indicate|demonstrate|show|illustrate)\b/g,
        "$1 $2 the $3 suggest")
      .replace(/\b(uses|use|used) ([a-z]+ )?to (?:indicate|demonstrate|show)\b/g,
        "$1 $2to suggest")
      /* "imply" (d138 暗示 "The author may imply that the policy
         has failed", pattern "This implies that..., rather than...")
         and evidence-subject "suggest" (d138 表明；暗示 "The data
         suggest a link", d139 "Studies suggest that...") are taught
         in the same lesson with the shared gloss 暗示, but typing
         one where the other is stored graded wrong. Only that use
         folds: an evidence/text-like subject (this/it/data/
         evidence/studies/the author/the word wasteful...), optional
         modal, and a that-clause or noun object. Person-suggestion
         "suggest" cannot take "imply" and stays distinct: "He
         suggested leaving earlier" / "She suggested that we leave
         early" never fold, and neither do the bare terms or the
         noun "implication". */
      .replace(/\b(this|it|that|evidence|data|results|figures|studies|research|findings|statistics|report|chart|graph|table|survey|experiment|trend|source|letter|text|author|writer|word|phrase|tone)( [a-z]+)?( (?:may|might|could|can))? (imply|implies|implied|implying)\b(?= (?:that|a|an|the)\b|$)/g,
        function (m, subj, extra, modal, verb) {
          return subj + (extra || "") + (modal || "") + " " +
            { imply: "suggest", implies: "suggests",
              implied: "suggested", implying: "suggesting" }[verb];
        })
      /* Complementizer "that" after a reporting/cognition verb is
         optional ("Studies suggest that sleep improves memory"
         d139, "She said that she was tired", "Teachers argue that
         phones..."), but dropping it graded wrong. Canon inserts
         the "that" before a clause subject (pronoun, determiner
         phrase with its verb, plural/mass/gerund subject), so the
         stored form and skeletons ("admitted that") are untouched:
         demonstrative "I think that book is good", purpose
         "so that", "provided that", noun "evidence that...",
         object uses ("know it well", "suggest solutions",
         "suggested leaving") never gain a "that". */
      .replace(/\b(tell|tells|told|warn|warns|warned|inform|informs|informed|remind|reminds|reminded) (me|you|him|her|us|them) (?=(?:(?:he|she|it) (?:is|was|has|had|will|would|can|could|may|might|should|must|[a-z]+s|[a-z]+ed)\b|(?:i|you|we|they) [a-z]+|there (?:is|are|was|were)|(?:the|a|an|this|these|those|my|your|his|her|its|our|their|every|each|all|many|most|some|no) [a-z]+ (?:is|are|was|were|has|have|had|will|would|can|could|may|might|should|must|[a-z]+s|[a-z]+ed)\b|(?:[a-z]+[a-rt-z]s|sleep|change|education|homework|traffic|pollution|technology|exercise|reading|smoking|work|time|money|health|life|music|english|research|evidence|data|information|progress|success|failure|growth|demand|access|support|pressure|stress|crime|poverty|inequality|unemployment|inflation|development|behaviour|behavior) (?!(?:to|a|an|the|in|on|of|for|with|and|or|by|at|from)\b)(?:is|are|was|were|has|have|had|will|would|can|could|may|might|should|must|[a-z]+s|[a-z]+ed|[a-z]+[a-wxz]\b)\b))/g,
        "$1 $2 that ")
      .replace(/\b(think|thinks|thought|say|says|said|know|knows|knew|suggest|suggests|suggested|indicate|indicates|indicated|demonstrate|demonstrates|demonstrated|show|shows|showed|imply|implies|implied|hope|hopes|hoped|believe|believes|believed|argue|argues|argued|claim|claims|claimed|contend|contends|contended|admit|admits|admitted|agree|agrees|agreed|feel|feels|felt|note|notes|noted|report|reports|reported|assume|assumes|assumed|suppose|supposes|supposed|expect|expects|expected|realise|realises|realised|realize|realizes|realized|understand|understands|understood|remember|remembers|remembered|warn|warns|warned|maintain|maintains|maintained|insist|insists|insisted|propose|proposes|proposed|promise|promises|promised|announce|announces|announced|reply|replies|replied|check|checks|checked|predict|predicts|predicted|point out|points out|pointed out) (?=(?:(?:he|she|it) (?:is|was|has|had|will|would|can|could|may|might|should|must|[a-z]+s|[a-z]+ed)\b|(?:i|you|we|they) [a-z]+|there (?:is|are|was|were)|(?:the|a|an|this|these|those|my|your|his|her|its|our|their|every|each|all|many|most|some|no) [a-z]+ (?:is|are|was|were|has|have|had|will|would|can|could|may|might|should|must|[a-z]+s|[a-z]+ed)\b|(?:[a-z]+[a-rt-z]s|sleep|change|education|homework|traffic|pollution|technology|exercise|reading|smoking|work|time|money|health|life|music|english|research|evidence|data|information|progress|success|failure|growth|demand|access|support|pressure|stress|crime|poverty|inequality|unemployment|inflation|development|behaviour|behavior) (?!(?:to|a|an|the|in|on|of|for|with|and|or|by|at|from)\b)(?:is|are|was|were|has|have|had|will|would|can|could|may|might|should|must|[a-z]+s|[a-z]+ed|[a-z]+[a-wxz]\b)|[a-z]+ing (?:[a-z]+ )?(?:is|are|was|were|has|have|had)\b))/g,
        "$1 that ")
      /* "arrange" (d92 安排, stored "Could we arrange a meeting
         next week?" / "let us arrange a time") and verb "schedule"
         (d149 时间表；安排) are the same verb before a meeting/time
         noun, but typing one where the other is stored graded
         wrong. Only that use folds: noun "the schedule shows
         buses...", "follow your schedule", the bare terms, and
         "schedule to meet" (the taught pattern is "arrange to
         meet") never fold. */
      .replace(/\b(schedule|schedules|scheduled|scheduling) (?:(a|an|the|our|your|his|her|their|my|this|that) )?(meetings?|times?|appointments?|interviews?|calls?|lessons?|classes|visits?|tours?|sessions?|events?)\b/g,
        function (m, verb, det, noun) {
          return { schedule: "arrange", schedules: "arranges",
            scheduled: "arranged", scheduling: "arranging" }[verb] +
            " " + (det ? det + " " : "") + noun;
        })
      .replace(/\bscheduled for\b/g, "arranged for")
      /* "start" (d30, 开始, stored "The lesson starts at nine") and
         "begin" (stored "Every study begins with a question", "the
         show began") are the same verb, but typing one where the
         other is stored graded wrong. Only verb forms fold: the
         noun "the beginning of the story", noun "a good start /
         from the start" and the bare terms stay distinct. */
      .replace(/\bbegins\b/g, "starts")
      .replace(/\b(began|begun)\b/g, "started")
      .replace(/\b(am|is|are|was|were|be|been) beginning\b/g, "$1 starting")
      .replace(/\bbeginning(?= (?:to|with)\b)/g, "starting")
      .replace(/\bbegin(?= [a-z])/g, "start")
      /* "speak" (d22, 说话 "Please speak slowly") and "talk" (d25,
         谈话 "They talk about football") are the same verb before
         to/about/with or a manner adverb, but typing one where the
         other is stored graded wrong. Only that use folds: a
         language object ("speak English", never "talk English"),
         the noun "a talk / talk show" and the bare terms stay
         distinct. */
      .replace(/\btalks(?= (?:to|about|with|slowly|quickly|loudly|quietly|clearly|softly)\b)/g, "speaks")
      .replace(/\btalked(?= (?:to|about|with|slowly|quickly|loudly|quietly|clearly|softly)\b)/g, "spoke")
      .replace(/\btalking(?= (?:to|about|with|slowly|quickly|loudly|quietly|clearly|softly)\b)/g, "speaking")
      .replace(/\btalk(?= (?:to|about|with|slowly|quickly|loudly|quietly|clearly|softly)\b)/g, "speak")
      .replace(/\bspoken(?= (?:to|about|with)\b)/g, "spoke")
      /* "big" (d18, 大的 "They live in a big house") and "large"
         (stored "Africa is a large continent" / "A large proportion
         of students...") are the same size adjective attributively
         and predicatively, but typing one where the other is stored
         graded wrong. Only that use folds: the bare terms, the
         idioms "at large / by and large", the size label "medium
         and large" and "largely" stay distinct. */
      .replace(/\bby and large\b/g, "byandlarge")
      .replace(/\bat large\b/g, "atlarge")
      .replace(/\blargest(?= [a-z])/g, "biggest")
      .replace(/\blarger(?= (?:[a-z]|than\b))/g, "bigger")
      .replace(/\blarge(?= [a-z])/g, "big")
      .replace(/\b(is|are|was|were|be|been|seems|seemed|looks|looked|how|too|very|so|not) large\b/g, "$1 big")
      /* "buy" (d18, 买 "I want to buy a new phone") and
         "purchase" are the same verb: the course itself teaches
         "'Purchase' is a formal synonym for 'buy'" (d135) and
         stores "making a large purchase" (d129), but typing one
         where the other is stored graded wrong. Only the verb
         (and noun "a large purchase/buy") folds: the mention
         "'Purchase' is a formal synonym for 'buy'", compounds
         "purchase price/order", "the purchase of..." and the
         bare terms stay distinct. */
      .replace(/\bpurchase(?= (?:is|was|of|price|order|history|decisions?)\b)/g,
        "purchaseword")
      .replace(/\bsynonym for purchase\b/g, "synonym for purchaseword")
      .replace(/\bpurchases\b/g, "buys")
      .replace(/\bpurchased\b/g, "bought")
      .replace(/\bpurchasing\b/g, "buying")
      .replace(/\bpurchase(?= [a-z])/g, "buy")
      .replace(/([a-z]+) purchase$/g, "$1 buy")
      .replace(/purchaseword/g, "purchase")
      /* "choose" (d64, 选择 "Choose a topic you know well" d93,
         "Which subjects will you choose next year?" d78) and
         "select" (stored "Writers should select the main trends"
         d115, dictation "Then select key points" d156) are the
         same transitive verb, but typing one where the other is
         stored graded wrong. Only that use folds: "choose to
         stay" takes a to-infinitive "select to stay" cannot take,
         adjectival "a select few" (elite) cannot take "choose",
         and the bare terms / nouns "choice" vs "selection" stay
         distinct. Passive/adjectival "selected" is "chosen";
         active past "selected" is "chose". */
      .replace(/\b(am|is|are|was|were|be|been|being|has|have|had|having) selected\b/g,
        "$1 chosen")
      .replace(/\b(a|an|the|these|those|this|that|each|every|all|any|no) selected(?= [a-z])/g,
        "$1 chosen")
      .replace(/^selected(?= [a-z]+s\b)/, "chosen")
      .replace(/\bselected\b(?! to\b)/g, "chose")
      .replace(/\bselecting\b(?! to\b)/g, "choosing")
      .replace(/\bselects\b(?! to\b)/g, "chooses")
      .replace(/\bselect\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset),
            after = whole.slice(offset + m.length);
        if (!/^ (?!(?:to|few|group|groups|audience|company)\b)[a-z]/.test(after))
          return m;
        if (/\b(a|an|the|this|that|very) $/.test(before)) return m;
        return "choose";
      })
      /* "sick" (d6, 生病的 "Tom is sick today", "The doctor helps
         sick people" d14) and "ill" (stored "If you feel ill" d36,
         "When you feel ill" d46, "he was ill" d60, dictation "She
         said that she was ill" d65, "make you ill" d77) are the
         same adjective for being unwell, but typing one where the
         other is stored graded wrong. Only that use folds: the
         idiom "sick of" (fed up), compounds "sick leave/day",
         "ill health/manners/will/effects" and the bare terms stay
         distinct. */
      .replace(/\b(am|is|are|was|were|be|been|being|feel|feels|felt|look|looks|looked|seem|seems|seemed|get|gets|got|become|becomes|became|stay|stays|stayed|remain|remains|remained) ill\b(?! of\b)/g,
        "$1 sick")
      .replace(/\b(make|makes|made) (you|me|him|her|us|them|people|children) ill\b/g,
        "$1 $2 sick")
      .replace(/\bill (people|person|child|children|man|woman|patient|patients|baby|boy|girl|mother|father|worker|workers|student|students)\b/g,
        "sick $1")
      /* "sad" (d26, 难过的 "She feels sad when it rains", stored
         "She was sad because she had lost her phone") and
         "unhappy" (d99, 不开心的 "She felt unhappy about the
         result") are the same predicative adjective for feeling
         down, but typing one where the other is stored graded
         wrong. Only that use folds: attributive "a sad movie /
         sad news" cannot take "unhappy", the d99 prefix lesson
         "Add un- to happy and you get unhappy" is about the word
         itself, and the bare terms stay distinct. */
      .replace(/\b(am|is|are|was|were|be|been|being|feel|feels|felt|look|looks|looked|seem|seems|seemed|become|becomes|became|stay|stays|stayed|remain|remains|remained) unhappy\b/g,
        "$1 sad")
      .replace(/\b(and|but) unhappy(?=$| (?:because|about|when|after|before)\b)/g,
        "$1 sad")
      /* "study" (d9, 学习 "I study English for one hour a day",
         stored "I am studying English now" d25, "I studied English
         for an hour last night" d31) and "learn" (d30, 学习；学会
         "She is going to learn English", "Learning a language
         takes time" d48, "interested in learning French" d67) are
         the same verb before a language object, but typing one
         where the other is stored graded wrong. Only that use
         folds: "study hard" (d37), "Children learn fast" (d30),
         "learn from every mistake" (d100), "learn to swim", the
         noun "the study / studies suggest" and "online/machine
         learning" cannot swap and stay distinct. */
      .replace(/\bstudying(?= (?:english|chinese|french|spanish|german|japanese|korean|italian|portuguese|russian|arabic|(?:a |the |this |that |foreign )?languages?)\b)/g,
        "learning")
      .replace(/\bstudies(?= (?:english|chinese|french|spanish|german|japanese|korean|italian|portuguese|russian|arabic|(?:a |the |this |that |foreign )?languages?)\b)/g,
        "learns")
      .replace(/\bstudied(?= (?:english|chinese|french|spanish|german|japanese|korean|italian|portuguese|russian|arabic|(?:a |the |this |that |foreign )?languages?)\b)/g,
        "learned")
      .replace(/\bstudy(?= (?:english|chinese|french|spanish|german|japanese|korean|italian|portuguese|russian|arabic|(?:a |the |this |that |foreign )?languages?)\b)/g,
        "learn")
      /* "initially" (d160, 最初 "Initially, the raw material is
         crushed into powder", stored back-translation) and "at
         first" (d167, 起初 "At first, I found it extremely
         difficult", stored back-translation) are the same
         clause-edge sequence adverb, but typing one where the
         other is stored graded wrong. Only the clause-initial/
         final phrase folds: the idioms "at first sight/glance/
         hand", a bare "at first" and the reply "at first, yes"
         (d123 listening) cannot take "initially" and stay
         distinct. (CANON already folded "first" to "1st".) */
      .replace(/^at 1st(?= (?!(?:sight|glance|hand|yes|no)\b)[a-z])/, "initially")
      .replace(/ at 1st$/, " initially")
      /* "need" (d30, 需要 "Plants need water and sun") and
         "require" (d103/d134, 需要；要求 "This course requires
         regular attendance", quiz fill answer "require") are the
         same verb before a noun object, but typing one where the
         other is stored graded wrong. Only that use folds:
         "need to find" takes a to-infinitive "require to find"
         cannot take, and passive "are required to sign in" (d103)
         is obligation, not "are needed to sign in", so a following
         "to" blocks every form; adjectival "required attendance"
         (before a noun) never folds either. */
      .replace(/\brequires\b(?! to\b)/g, "needs")
      .replace(/\brequire\b(?! to\b)/g, "need")
      .replace(/\brequiring\b(?! to\b)/g, "needing")
      .replace(/\b(is|are|was|were|be|been|being) required\b(?! to\b)(?=$| (?:for|by|in|at|on|here|there)\b)/g,
        "$1 needed")
      /* "demand" the verb (d144 要求 "Workers demand that the
         company improve safety", "Online study demands
         considerable self-discipline") is the same 要求 verb as
         require above ("online learning requires
         self-discipline", "This problem requires urgent action"),
         but typing one where the other is stored graded wrong.
         Only the transitive verb folds onto need (require's canon
         form): noun demand 需求 ("demand for bicycles rose",
         "demand fell", "meet demand", "housing demand", "wishes
         and demands") takes no object here, passive "are demanded
         to sign in" is ungrammatical where "are required to"
         (d103) is stored, adjectival "a demanding job" cannot
         take "needing", and the bare term stays distinct. */
      .replace(/\b(demand|demands|demanded|demanding)\b/g,
        function (m, form, offset, whole) {
          var before = whole.slice(0, offset);
          var after = whole.slice(offset + m.length);
          var next = /^ ([a-z]+)/.exec(after);
          if (!next) return m;
          if (/^(?:for|and|or|to|by|in|on|at|from|with|is|are|was|were|be|fell|falls|fall|rose|rises|rise|peaked|peaks|spreads|spread|tends|tended|grows|grew|continues|continued|remains|remained|exceeds|dropped|drops|increased|increases|decreased|decreases|declined|declines|decline|shrank|contracted|weakened|eased|slowed|growth|supply)$/.test(next[1]) ||
              /ly$/.test(next[1]))
            return m;
          if (form === "demanding" &&
              !/^(?:that|a|an|the|this|that|these|those|my|your|his|her|its|our|their)$/.test(next[1]))
            return m;
          if (/(?:^| )(?:a|an|the|this|that|these|those|my|your|his|her|its|our|their|meet|of|in|rising|growing|high|low|strong|weak|housing) $/.test(before))
            return m;
          if (form === "demanded" &&
              /(?:^| )(?:is|are|was|were|be|been|being) $/.test(before))
            return m;
          return { demand: "need", demands: "needs",
                   demanded: "needed", demanding: "needing" }[form];
        })
      /* Active past "The course required regular attendance" is
         the same slot as demanded above, but need-require only
         folded passive required; fold the active form too, never
         adjectival "the required form / required attendance" or
         "required by/to/for" (d103/d175). */
      .replace(/\brequired\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset);
        var after = whole.slice(offset + m.length);
        var next = /^ ([a-z]+)/.exec(after);
        if (!next || !before) return m;
        if (/^(?:to|by|for|in|at|on|here|there|and|or)$/.test(next[1]))
          return m;
        if (/(?:^| )(?:is|are|was|were|be|been|being|a|an|the|this|that|these|those|my|your|his|her|its|our|their) $/.test(before))
          return m;
        return "needed";
      })
      /* "finish" (完成；结束 "Finish your homework first", "I had
         finished my homework before dinner") and "complete" (d154,
         完成；填完 "Complete the summary using words from the
         passage", "Please complete the questionnaire online") are
         the same transitive verb before an object, but typing one
         where the other is stored graded wrong. Only that use
         folds: intransitive "finish early / class finishes at
         three thirty / before you finish", gerund object "finished
         building the bridge" and noun "finish line" cannot take
         "complete", and adjectival "brief but complete" /
         "complete assimilation" cannot take "finish", so the base
         form needs an object (or a bare/to-infinitive slot) and
         "completed" never folds before a gerund or early/late. */
      .replace(/^complete$/, "finish")
      .replace(/\bto complete(?=$| (?:by|before|on|in|at)\b)/g,
        "to finish")
      .replace(/\bcomplete(s)?(?= (?:the|a|an|my|your|his|her|its|our|their|this|that|these|those|it|them|all|each|every|both)\b)/g,
        function (m, s) { return s ? "finishes" : "finish"; })
      .replace(/\bcompleting (?!(?:[a-z]+ing|early|late)\b)/g,
        "finishing ")
      .replace(/\bcompleted (?!(?:[a-z]+ing|early|late)\b)/g,
        "finished ")
      .replace(/\bcompleted$/, "finished")
      /* "problem" (d90, 问题 "Traffic is a big problem in this
         city") and "issue" (d106, 问题；议题 "Housing is a major
         issue in big cities") are the same noun in the course's
         problem-solution writing, and the d103 quiz already
         accepts "This issue should be handled seriously" beside
         the stored problem form, but typing one where the other
         is stored graded wrong. Only the problem sense folds:
         after a size/topic adjective, "this/that issue", or bare
         "an issue" (= a problem, article included). A maths
         problem is a specific exercise, "No problem" is the
         polite formula, and the bare terms keep their own gloss
         nuance （问题 vs 问题；议题）, so none of those fold. */
      .replace(/\ban issue\b/g, "a problem")
      .replace(/\b(this|that) issue\b/g, "$1 problem")
      .replace(/\b(big|major|serious|main|social|policy|significant|real|separate|minor|temporary|key|important|global|environmental|health|housing|traffic|economic|political) issue(s)?\b/g,
        function (m, adj, s) { return adj + " problem" + (s || ""); })
      /* "opportunity" (d55/d101/d125, 机会 "He missed a great
         opportunity to study abroad") and "chance" (d89, 机会；可能性，
         and the d97 listening "Everyone should have a chance to
         learn" = 学习的机会） are the same noun in the chance-to-do
         sense, but typing one where the other is stored graded
         wrong. Only that sense folds: "an opportunity to" (article
         included, like "an issue"), determiner + opportunity + to,
         an adjective phrase ("a fair opportunity" = "a fair
         chance", d125), and plural "opportunities to". The 可能性
         sense ("a chance of snow"), "by chance", "into an
         opportunity", "take the opportunity" (vs take the
         chance = risk it) and the bare terms keep their own gloss
         nuance and stay distinct. Plural "opportunities" in the
         stored d55 sentence ("Cities offer more job
         opportunities") is the same countable 机会 noun as
         "chances" after a domain noun (job/career/...), a
         quantifier/adjective (more/many/equal/missed/...) or
         before "for", so those fold too; bare "opportunities"
         and the 可能性 sense stay distinct. */
      .replace(/\ban opportunity to\b/g, "a chance to")
      .replace(/\b(the|this|that|every|each|no|my|your|his|her|its|our|their) opportunity to\b/g,
        "$1 chance to")
      .replace(/\b(great|good|fair|excellent|real|rare|unique|wonderful|fantastic|golden|second|another|last|first|equal|better|best) opportunity\b/g,
        "$1 chance")
      .replace(/\bopportunities to\b/g, "chances to")
      .replace(/\b(job|career|work|education|learning|business|training) opportunities\b/g,
        "$1 chances")
      .replace(/\b(more|many|few|fewer|equal|missed|new|great|good|better|best|real|rare|various|different|limited) opportunities\b/g,
        "$1 chances")
      .replace(/\bopportunities for\b/g, "chances for")
      /* "chiefly" (d106) and "primarily" (d165) are taught with
         the identical gloss 主要地 in parallel passive examples
         ("The delay was chiefly caused by traffic" / "The change
         is primarily driven by urbanisation"), and stored
         back-translations use "mainly because ..." the same way,
         but typing one where another is stored graded wrong.
         All three are the same "mainly" adverb taking no
         complement, so "chiefly"/"mainly" fold to "primarily";
         adjectival "primary"/"chief" and "mostly" (for the most
         part, "mostly peaceful") stay distinct. */
      .replace(/\b(?:chiefly|mainly)\b/g, "primarily")
      /* "certainly" (d68, 肯定） and "definitely" (d89, 肯定地） are
         the same certainty adverb in parallel stored examples
         ("He will certainly come" / "I will definitely help you"),
         but typing one where the other is stored graded wrong.
         Both take no complement, so "definitely" folds to
         "certainly"; adjectival "certain" ("I am certain") and
         weaker "probably" （很可能） stay distinct. */
      .replace(/\bdefinitely\b/g, "certainly")
      /* "perhaps" (d68, 也许) and "possibly" (d68/d89, 可能) are
         taught in the same lesson as the same uncertainty adverb in
         parallel stored examples ("Perhaps we should wait" / "It
         could possibly rain later" / "We might possibly move next
         year"), but typing one where the other is stored graded
         wrong. Both take no complement, so "possibly" folds to
         "perhaps"; stronger "probably" （很可能） and adjective
         "possible" stay distinct. */
      .replace(/\bpossibly\b/g, "perhaps")
      /* "maybe" (d55 stored sentence "Maybe I will work in the
         city", 也许） is the same uncertainty adverb as "perhaps"
         (d68, 也许， "Perhaps we should wait"), but typing one
         where the other is stored graded wrong. Adverbial "maybe"
         folds to "perhaps" (joining "possibly" above); the noun
         use after a determiner ("a definite maybe") keeps its
         form, so "a perhaps" stays wrong. No lookbehind (older
         iOS Safari): the callback inspects the preceding text. */
      .replace(/\bmaybe\b/g, function (m, offset, whole) {
        return /\b(?:a|an|the|this|that|definite|possible)\s+$/
          .test(whole.slice(0, offset)) ? m : "perhaps";
      })
      /* Indefinite -one/-body pronouns are exact synonyms: stored
         "Everyone must follow the law", "Someone stole my bike",
         "Nobody ever uses cash" and "Do not tell anyone your
         password" rejected everybody / somebody / no one / anybody.
         The -body forms (and nobody) fold to the -one forms,
         possessives included; "every one" (each one, two words)
         is a different phrase and never folds. */
      .replace(/\beverybody('s)?\b/g, "everyone$1")
      .replace(/\bsomebody('s)?\b/g, "someone$1")
      .replace(/\banybody('s)?\b/g, "anyone$1")
      .replace(/\bnobody('s)?\b/g, "no one$1")
      /* "probably" (d35/d68/d89, 很可能) and adverbial "likely"
         (d139, same gloss) are the same prediction adverb in the
         stored pattern "It will probably rain tomorrow" (d89
         pattern, quiz and listening), but typing "It will likely
         rain tomorrow" graded wrong. Only the adverbial use
         folds: after will/would before a verb, or after a be-verb
         before a place preposition ("She is likely at home",
         d68 probably example). Adjectival "Prices are likely to
         rise" (d89/d139), "more likely to", "Rain is likely
         tomorrow" and bare "likely" keep their form, so
         "probably to rise" stays wrong; "unlikely" is a
         different word and never folds. */
      .replace(/\b(will|would) likely (?=[a-z])/g, "$1 probably ")
      .replace(/\b(is|are|was|were) likely (?=(?:at|in|on|near|inside|outside|behind|under|over|with|without)\b)/g,
        "$1 probably ")
      /* The essay-opener pattern is taught as "This essay will
         discuss both sides..." (d112) and "This essay will examine
         the causes..." (d134), and d134's own back-translation
         accepts the discuss variant, but typing one verb where the
         other is stored graded wrong. Only the "this essay will"
         opener folds; bare discuss/examine and other subjects
         ("We will discuss/examine...") stay distinct. */
      .replace(/\bthis essay will discuss\b/g, "this essay will examine")
      /* "in conclusion" (d147, 总之；最后), "in summary" (d171,
         总之；概括而言), "to conclude" (d112) and "to summarise"
         (d116, CANON already folds it to "summarize") are the same
         sentence-opening summariser in parallel stored examples
         ("In conclusion, small habits create large change" /
         "In summary, the policy has been beneficial" / "To
         conclude, both sides have merit" / "To summarise, we
         support the motion"), but typing one where another is
         stored graded wrong. "in summary" folds wherever the
         adverbial sits (not "in summary form"); the "to" forms
         only fold sentence-initially or bare, so verb "we need to
         conclude the meeting" and bare nouns "summary" /
         "conclusion" stay distinct. */
      .replace(/\bin summary\b(?! form\b)(?= [a-z])/g, "in conclusion")
      .replace(/^to (?:conclude|summarize)(?= [a-z])/, "in conclusion")
      .replace(/^(?:in summary|to conclude|to summarize)$/,
        "in conclusion")
      /* "in short" is taught as the same conclusion signal ("The
         lecturer signals conclusions with phrases like 'in
         short'"), but typing it where "in conclusion" / "in
         summary" is stored (or the reverse) graded wrong. Only
         the adverbial before a clause subject (determiner,
         pronoun or quantifier) and the bare term fold, so
         "in short answers, keep the auxiliary" and "in short
         supply" keep their form. */
      .replace(/\bin short (?=(?:the|a|an|this|that|these|those|it|we|they|he|she|i|you|there|my|your|his|her|our|their|both|all|many|most) )/g,
        "in conclusion ")
      .replace(/^in short$/, "in conclusion")
      /* "free time" (d64 空闲时间 "If I had more free time, I
         would read more") and "in my spare time" (d166 在空闲时间
         "In my spare time, I read history books") name the same
         leisure time, but typing one where the other is stored
         graded wrong. Only the "spare time" phrase folds, so
         "spare part/room" (extra) and "free ticket" (no cost)
         keep their form. */
      .replace(/\bspare time\b/g, "free time")
      /* "instead of ...ing" and "rather than ...ing" are taught as
         the same alternative frame ("Instead of banning cars
         completely, the city charged for parking" / "Rather than
         fearing change, workers need support to adapt", and
         mid-sentence "paraphrase instead of copying it" /
         "combine the two rather than choosing one"), but swapping
         them graded wrong. Only the gerund frame (and a determiner
         noun phrase, "instead of a big city") folds, so the bare-
         verb frame "She walks rather than drives" / "Guess rather
         than leave blanks" keeps its form and "instead of drives"
         stays wrong. */
      .replace(/\binstead of (?=[a-z]+ing\b)/g, "rather than ")
      .replace(/\binstead of (?=(?:a|an|the|this|that|these|those|my|your|his|her|our|their) )/g,
        "rather than ")
      /* "every day" (每天, "Reading every day builds your
         vocabulary"), "each day" (每天, "Listen, speak, read and
         write a little each day") and adverbial "daily" (每天,
         d71 "He practised daily", d77 "walking daily", d97 "when
         you practise daily") are the same frequency, but swapping
         them graded wrong. "each day" always folds. "daily" folds
         only in adverb slots: sentence-initial before a clause
         subject, at the end after a verb, before a connector, or
         after an -ing/-ed verb before a verb. Adjectival "daily
         life/lives/effort/practice/schedule", "the daily
         newspaper" and one-word "everyday" (日常的) keep their
         form, so "every day life" stays wrong. No lookbehind
         (older iOS Safari). */
      .replace(/\beach day\b/g, "every day")
      .replace(/\bdaily\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset).trim(),
            after = whole.slice(offset + m.length).trim(),
            prev = before ? before.split(" ").pop() : "",
            next = after ? after.split(" ")[0] : "";
        if (!prev &&
            /^(i|you|he|she|it|we|they|the|a|an|this|that|these|those)$/
              .test(next))
          return "every day";
        if (!prev ||
            /^(the|a|an|this|that|these|those|my|your|his|her|its|our|their|more|most|regular)$/
              .test(prev))
          return m;
        if (!next) return "every day";
        if (/^(as|and|but|so|because|when|before|after|to|consequently|therefore|thus|hence|however|moreover|furthermore|nevertheless|meanwhile|instead|finally|in|at|on)$/
              .test(next))
          return "every day";
        if (/(ing|ed)$/.test(prev) && /^[a-z]+s$/.test(next))
          return "every day";
        return m;
      })
      /* "the majority of" (d115/d157, 大多数 "The majority of
         people travel by bus", "The majority of residents support
         the plan") and "most" (d50 "Most people use a smartphone
         every day") are the same quantifier, but typing one where
         the other is stored graded wrong. Only the "of" frame
         folds: before a determiner/pronoun it becomes "most of"
         ("the majority of the people" -> "most of the people"),
         before a bare noun just "most". Bare "majority", "the
         majority" with no "of", "majority vote" and "a majority
         of one" keep their form. */
      .replace(/\b(?:the|a) majority of (the|these|those|them|us|you|it|my|your|his|her|their|our) /g,
        "most of $1 ")
      .replace(/\b(?:the|a) majority of (?!(?:one|two|three|four|five|six|seven|eight|nine|ten)\b)(?=[a-z])/g,
        "most ")
      /* "a number of" (d134 许多 "A number of factors contribute
         to this problem / traffic congestion") and "many" (d28
         许多（可数） "Many people like football") are the same
         quantifier before a plural noun, but swapping them graded
         wrong. Only that frame folds (a large/great number of
         too; one optional adjective in between, or "many of"
         before a determiner/pronoun). "the number of" （数量，
         singular verb), "a small number of" （少数）, bare
         "a number of" and a singular noun ("a number of one")
         keep their form. */
      .replace(/\ba (?:large |big |great )?number of (the|these|those|them|us|you|my|your|his|her|their|our) /g,
        "many of $1 ")
      .replace(/\ba (?:large |big |great )?number of ([a-z]+)(?: (?=([a-z]+)))?/g,
        function (m, w1, w2) {
          var IRREG = { people: 1, children: 1, men: 1, women: 1,
            feet: 1, teeth: 1, geese: 1, mice: 1, oxen: 1 };
          var plural = function (w) {
            return !!w && w !== "news" && (IRREG[w] ||
              (w.length > 2 && /s$/.test(w) &&
               !/(?:ss|us|is)$/.test(w)));
          };
          if (plural(w1) || plural(w2))
            return "many " + w1 + (w2 ? " " : "");
          return m;
        })
      /* "in the long run" (vocab 从长远看) and "in the long term"
         (pattern "Y is preferable in the long term", 长期看) are
         the same adverbial, bare phrase included, but swapping
         them graded wrong. Only the exact "in the long term"
         phrase folds: "in the short term" (opposite), adjective
         "long-term" and noun "a long term" keep their form. */
      .replace(/\bin the long term\b/g, "in the long run")
      /* "in particular" (d147/d167, 尤其；特别, "I enjoy team
         sports, in particular football", "New employees, in
         particular, may struggle") and "especially"/
         "particularly" ("especially with large classes",
         "especially when parents disagree") are the same
         focusing adverb, but swapping them graded wrong.
         Especially/particularly fold to "in particular" only in
         focusing slots: bare, sentence-initial before a clause,
         before a preposition or when/if clause, parenthetical
         before a modal/be-verb, or before a noun phrase.
         Before an adjective or participle ("especially
         important", "especially invited") "in particular"
         cannot stand, so particularly folds to especially
         there instead and "in particular important/invited"
         stays wrong; bare "particular" stays distinct.
         No lookbehind (older iOS Safari). */
      .replace(/\b(?:especially|particularly)\b/g,
        function (m, offset, whole) {
          var before = whole.slice(0, offset),
              after = whole.slice(offset + m.length),
              next = (after.trim().split(" ")[0] || ""),
              rest = after.trim().split(" ").slice(1).join(" ");
          if (!before.trim() && !after.trim()) return "in particular";
          if (!before.trim() &&
              /^(i|you|he|she|it|we|they|the|a|an|this|that|these|those)$/
                .test(next))
            return "in particular";
          if (/^(with|when|if|at|in|on|for|during|after|before)$/
                .test(next))
            return "in particular";
          if (/^(may|might|can|could|will|would|should|must|is|are|was|were|has|have|had)$/
                .test(next) &&
              !/\b(is|are|was|were|be|been|being) $/.test(before))
            return "in particular";
          if (/^(the|a|an|this|that|these|those|my|your|his|her|its|our|their)$/
                .test(next))
            return "in particular";
          /* Bare noun phrase ("especially football", "especially
             children in my class"): next word is not an adjective,
             adverb or participle, and what follows it is the end
             or a preposition/verb, not another noun it modifies. */
          if (next && !/(ly|ful|less|ous|ive|ant|ent|able|ible|ic|ed|ing)$/
                .test(next) &&
              !/^(important|useful|good|bad|difficult|hard|easy|large|small|young|old|new|past|great|high|low|strong|weak|clear|true|false|busy|free|happy|sad|hot|cold|warm|cool|fast|slow|early|late|long|short|big|full|empty|ready|sure|certain|likely|possible|necessary|common|popular|famous|serious|special|general|local|public|private|personal|social|natural|normal|simple|similar|different|available|responsible|effective|successful|beautiful|careful|helpful|powerful|wonderful|dangerous|expensive|cheap|rich|poor|safe|healthy|hungry|tired|angry|afraid|alone|alive|asleep|awake)$/
                .test(next) &&
              (!rest ||
               /^(in|on|at|for|with|from|to|of|and|or|but|is|are|was|were|has|have|had|will|would|can|could|may|might|should|must)\b/
                 .test(rest)))
            return "in particular";
          return m === "particularly" ? "especially" : m;
        })
      /* "impact" and "influence" are taught side by side in d110
         with the same gloss 影响 in parallel stored examples
         ("Technology has had a huge impact on education" /
         "Parents strongly influence children's habits", plus
         "has an impact" and "influences how we cope"), but typing
         one where the other is stored graded wrong. Noun and verb
         forms fold to "impact"; the idiom "under the influence"
         and adjective "influential" stay distinct. */
      .replace(/\binfluenc(e|es|ed|ing)\b/g,
        function (m, suf, offset, whole) {
          if (suf === "e" && /\bunder the $/.test(whole.slice(0, offset)))
            return m;
          return suf === "es" ? "impacts"
            : suf === "ed" ? "impacted"
            : suf === "ing" ? "impacting" : "impact";
        })
      /* "effect" (d90/d110, 影响；效果, "The new law had a good
         effect", "had little effect", "have a real effect on local
         climate") and "impact" (d110, 影响, "has had a huge impact
         on education", "has an impact") are the same noun in
         parallel stored examples, but typing one where the other is
         stored graded wrong. Only the noun folds: "side effects"
         (d131), "special/sound/visual effects", the idioms "in
         effect" / "take effect" / "come into effect" / "for effect"
         / "to no effect", "cause and effect", verb "effect change"
         and the bare terms stay distinct. */
      .replace(/\beffects?\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset),
            after = whole.slice(offset + m.length);
        if (!before.trim() && !after.trim()) return m;
        if (/\b(side|special|sound|visual) $/.test(before)) return m;
        if (/\b(in|into|for) $/.test(before) && m === "effect") return m;
        if (/\b(take|takes|took|taking|bring|brings|brought) $/
              .test(before) && m === "effect") return m;
        if (/\bto (no|some|that|this) $/.test(before)) return m;
        if (/\bcause and $/.test(before)) return m;
        if (/^ (change|changes|reform|reforms)\b/.test(after) &&
            /\b(to|will|can|could|may|might|must|should) $/
              .test(before)) return m;
        return m === "effects" ? "impacts" : "impact";
      })
      /* Verb "affect" (d76 "Climate change affects farmers
         everywhere", d134 "sleep affects learning") is the same
         影响 verb as "influence"/"impact" (d110, folded above),
         but typing one where the other is stored graded wrong.
         Verb forms fold to the impact forms; the bare term and
         noun-slot uses ("a huge affect on...", "a flat affect")
         stay distinct, so noun misuse is not accepted. */
      .replace(/\baffect(s|ed|ing)?\b/g,
        function (m, suf, offset, whole) {
          var before = whole.slice(0, offset),
              after = whole.slice(offset + m.length);
          if (!before.trim() && !after.trim()) return m;
          if (!suf && /\b(a|an|the|this|that|huge|big|great|real|good|bad|positive|negative|direct|strong|major|minor|significant|little|much|flat|blunted) $/
                .test(before)) return m;
          if (suf === "s" && /\b(the|these|those) $/.test(before))
            return m;
          return suf === "s" ? "impacts"
            : suf === "ed" ? "impacted"
            : suf === "ing" ? "impacting" : "impact";
        })
      /* Verb "advocate" (d162 提倡；主张， "Those who advocate a
         four-day week cite productivity studies") and verb
         "support" (d53/d83/d111 支持， patterns "Some people
         support the plan", "our team strongly supports the
         motion") are the same back-a-policy verb in parallel
         stored examples, but typing one where the other is
         stored graded wrong. Only the verb folds onto support:
         the noun person ("a strong advocate for children",
         "advocates of reform", sentence-start "Advocates
         welcomed..."), noun-slot misuse ("need extra advocate")
         and the bare terms stay distinct. No lookbehind. */
      .replace(/\badvocat(e|es|ed|ing)\b/g,
        function (m, suf, offset, whole) {
          var before = whole.slice(0, offset),
              after = whole.slice(offset + m.length);
          if (!before.trim() && !after.trim()) return m;
          if (/\b(a|an|the|this|that|these|those|my|your|his|her|its|our|their|strong|extra|sustained|public|leading|chief|main|key|vocal|passionate) $/
                .test(before)) return m;
          if (/^ (for|of)\b/.test(after)) return m;
          if (suf === "es" && !before.trim()) return m;
          if (suf === "es" &&
              /^ (welcomed|say|says|argue|argues|believe|believes|claim|claims|want|wants|call|calls|urge|urges)\b/
                .test(after)) return m;
          return suf === "es" ? "supports"
            : suf === "ed" ? "supported"
            : suf === "ing" ? "supporting" : "support";
        })
      /* "precisely" (d106 正是；确切地 "That is precisely what I
         meant", d169 精确地 "match precisely in meaning and
         tone") and "exactly" (d140 "tells you exactly what to
         improve", d154 "Copy the spelling exactly", d168
         "predict exactly how work will change", d169 "names
         exactly as they are") are the same adverb in parallel
         stored examples, but typing one where the other is
         stored graded wrong. Only the adverb inside a sentence
         folds onto exactly; the bare terms (vocab recall) and
         adjective "precise" stay distinct. */
      .replace(/\bprecisely\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset),
            after = whole.slice(offset + m.length);
        if (!before.trim() && !after.trim()) return m;
        return "exactly";
      })
      /* "entirely" (d138, "A literal reading misses the joke
         entirely") and "completely" (d72 "I agree with you
         completely", d127 "completely objective", d132
         "rejecting a source completely") are the same adverb
         （完全） in parallel stored examples, but typing one
         where the other is stored graded wrong. Only the
         adverb inside a sentence folds onto completely; the
         bare terms (vocab recall) and adjective "complete"
         stay distinct. */
      .replace(/\bentirely\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset),
            after = whole.slice(offset + m.length);
        if (!before.trim() && !after.trim()) return m;
        return "completely";
      })
      /* Verb "forecast" (d173, 预测， "Forecast the answer type
         before the recording starts") and verb "predict" (d89/d168,
         预测， "It is hard to predict the weather", plus the d173
         pattern "Before listening, I predict answer types") are the
         same verb in parallel stored examples, but typing one where
         the other is stored graded wrong. Only the verb folds: the
         noun "weather forecast" / "the forecast says ..." (d35),
         noun "weather forecasting", plural noun "weather
         forecasts" and the bare terms stay distinct. */
      .replace(/\bforecast(ing|ed|s)?\b/g,
        function (m, suf, offset, whole) {
          var before = whole.slice(0, offset),
              after = whole.slice(offset + m.length);
          if (suf === "ing")
            return /\bweather $/.test(before) ? m : "predicting";
          if (suf === "ed") return "predicted";
          if (suf === "s")
            return /\b(he|she|it) $/.test(before) ? "predicts" : m;
          if (!before.trim() && !after.trim()) return m;
          if (/\b(the|a|an|this|that|weather|latest|official|economic|annual|daily) $/
                .test(before)) return m;
          if (/^ (says|is|was|for)\b/.test(after)) return m;
          if (!before.trim() && /^ [a-z]/.test(after)) return "predict";
          if (/\b(to|will|would|can|could|may|might|must|should|i|you|he|she|we|they|hard|difficult|easy|try|tries|tried|need|needs|want|wants|help|helps|then|first|please|do|does|did|not|never|always|often) $/
                .test(before) && /^ [a-z]/.test(after))
            return "predict";
          return m;
        })
      /* Noun "section" (d153 部分；章节 "This section explains the
         causes of the problem") and noun "segment" (d157 部分；扇区
         "The largest segment represents food spending") are the
         same part-of-a-whole noun in parallel stored examples, but
         typing one where the other is stored graded wrong. Only
         the noun after a determiner/ordinal/size adjective (or
         before of/is/explains-style verbs) folds onto section:
         IELTS "Section Three" (d173) is a named test part and
         never takes segment, verb "segment the market", noun
         modifier "market segment" and the bare terms stay
         distinct. */
      .replace(/\bsegments?\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset),
            after = whole.slice(offset + m.length);
        if (!before.trim() && !after.trim()) return m;
        if (/\b(the|a|an|this|that|these|those|each|every|first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)|next|previous|following|final|last|main|largest|smallest|biggest|large|big|small|single|whole|entire|separate|different|same|other|another|new|upper|lower|top|bottom) $/
              .test(before))
          return m === "segments" ? "sections" : "section";
        if (/^ (of|is|was|are|were|explains|represents|shows|covers|contains|describes|discusses)\b/
              .test(after) && /\b(in|of|from|into) $/.test(before))
          return m === "segments" ? "sections" : "section";
        return m;
      })
      /* "record" (d176, 录音；记录 "Record yourself and listen
         for repeated errors", d180 listening "Record your four
         scores and the evidence behind each") and "track" (d177,
         追踪；记录 "Track scores by section to see real
         progress") are the same keep-a-written-account verb before
         scores/progress/results/spending, but typing one where the
         other is stored graded wrong. Only that frame folds: the
         audio sense ("record yourself", "the recording will not
         repeat"), the sports noun ("broke the school record"),
         following a person/thing ("track it for one month" costs,
         tracking who holds which opinion) and the bare terms stay
         distinct. */
      .replace(/\b(record|records|recorded|recording)\b(?= (?:(?:the|a|an|this|that|these|those|each|every|all|my|your|his|her|its|our|their) )?(?:[a-z]+ )?(?:scores?|progress|results?|performance|spending|costs?|expenses|errors?|mistakes?)\b)/g,
        function (m, verb) {
          return { record: "track", records: "tracks",
            recorded: "tracked", recording: "tracking" }[verb];
        })
      /* "flexible" (d166, 灵活的, "My working hours are quite
         flexible", plus "flexible hours" / "online learning is
         flexible" / "a flexible vocabulary") and "adaptable"
         (d180, 适应性强的；灵活的, "Adaptable language adjusts to
         topic and audience") are the same adjective in parallel
         stored examples, but typing one where the other is stored
         graded wrong. Only the adjective in a sentence folds; the
         bare terms, noun "flexibility"/"adaptability" and verb
         "adapt" stay distinct. */
      .replace(/\badaptable\b/g, function (m, offset, whole) {
        if (!whole.slice(0, offset).trim() &&
            !whole.slice(offset + m.length).trim()) return m;
        return "flexible";
      })
      /* The article flips with the adjective ("a flexible
         vocabulary" / "an adaptable vocabulary"), so fold it too. */
      .replace(/\ban flexible\b/g, "a flexible")
      /* "claim" (d104, 声称 "He claimed that he had never seen the
         letter", "the witness claimed that he had seen the car")
         and "contend" (d161, 主张；认为 "Some contend that
         homework should be abolished in primary schools") are the
         same asserting verb before a that-clause, but typing one
         where the other is stored graded wrong. Only that use
         folds: noun "a claim / new claims", "claim it" (take it),
         "contend with" (deal with) and the bare terms keep their
         own gloss nuance and stay distinct. */
      .replace(/\bcontend(s|ed|ing)? that\b/g, function (m, suf) {
        return (suf === "s" ? "claims"
          : suf === "ed" ? "claimed"
          : suf === "ing" ? "claiming" : "claim") + " that";
      })
      /* Verb "highlight" (d106/d136, 突出；强调 "The report
         highlights a serious problem", "Highlight only the
         evidence that supports the conclusion") and verb
         "emphasise" (d137, 强调 "Speakers emphasise key points
         by repeating them", "Proponents of remote work emphasise
         flexibility") are the same verb before an object, but
         typing one where the other is stored graded wrong (and
         American "emphasizes/emphasizing" graded wrong too).
         Only the verb with something after it folds, onto the
         emphasize forms: noun "the highlight of ...", "a real
         highlight", "highlights of the match", noun "emphasis"
         and the bare terms stay distinct. */
      .replace(/\b(highlights?|highlighted|highlighting|emphasises?|emphasised|emphasising|emphasizes?|emphasized|emphasizing)\b/g,
        function (m, _stem, offset, whole) {
          var before = whole.slice(0, offset),
              after = whole.slice(offset + m.length);
          if (!after.trim()) return m;
          if (/^ (of|was|is|were|reel)\b/.test(after)) return m;
          if (/^highlights?$/.test(m) &&
              /\b(a|an|the|this|that|real|main|big|great) $/.test(before))
            return m;
          return /s$/.test(m) && !/(ise|ize)$/.test(m) ? "emphasizes"
            : /(ed|ised|ized)$/.test(m) ? "emphasized"
            : /ing$/.test(m) ? "emphasizing" : "emphasize";
        })
      /* Noun "benefit" (d131 益处 "The benefit of the vaccine far
         outweighs its small risk", d111 "the benefits are clear",
         d120 "both benefits and drawbacks", d161 "outweigh the
         benefits") and noun "advantage" (d72/d164 优点；优势 "One
         advantage is the low price", d112/d164 "the advantages
         outweigh the disadvantages") are the same noun in these
         stored sentences, but swapping them graded wrong. Only a
         noun-context benefit folds onto advantage: a determiner /
         adjective before it, or of/is/are/outweigh after it. The
         verb ("consumers benefit from...", "it benefits everyone",
         "who benefits?") and the bare terms stay distinct, so a
         typed "consumers advantage from..." still grades wrong. */
      .replace(/\bbenefits?\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset),
            after = whole.slice(offset + m.length);
        if (!before.trim() && !after.trim()) return m;
        var nounBefore = /\b(a|an|the|one|this|that|these|those|both|another|each|any|no|main|clear|significant|potential|real|great|big|major|minor|key|obvious|many|several) $/.test(before);
        var nounAfter = /^ (of|is|are|was|were|outweigh|outweighs|seem|seems)\b/.test(after) ||
          /^ and (drawbacks|disadvantages)\b/.test(after);
        if (!nounBefore && !nounAfter) return m;
        return m === "benefits" ? "advantages" : "advantage";
      })
      /* Countable "offence" (d128 罪行；违法行为 "Shoplifting is a
         relatively minor offence", pattern "proportionate to the
         offence") and countable "crime" (d81 犯罪；罪行 "Stealing a
         car is a serious crime", "several crimes in our town") are
         the same noun, but swapping them graded wrong. Only the
         countable use folds: plural offences, or a determiner /
         adjective before the singular. Uncountable "crime" ("Crime
         fell...", "reduce crime", "prevents crime") cannot take
         "offence", so a bare offence there stays wrong, and the
         bare terms keep their own gloss. */
      .replace(/\boffen[cs]es\b/g, "crimes")
      .replace(/\boffen[cs]e\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset);
        if (!/\b(a|an|the|this|that|each|every|any|no|first|second|serious|minor|major|petty|criminal|relatively) $/.test(before))
          return m;
        return "crime";
      })
      /* Verb "paraphrase" (d135/d154/d169 改写；释义 "Paraphrase
         the question instead of copying it"), verb "rephrase"
         (d135/d169 重新措辞 "Please rephrase the question in
         simpler language", "Rephrase the idea with a different
         sentence pattern", d169 "Alone is rephrased as on their
         own") and verb "reword" (d176 换说法表达 "Reword when you
         forget an exact word", cf. d176 quiz "Paraphrase when you
         forget an exact word") are the same verb, but swapping
         them graded wrong. Only the verb folds, onto the
         paraphrase forms: the noun "a paraphrase says...", "an
         accurate paraphrase adds..." cannot take "a rephrase",
         and the bare terms keep their own gloss. */
      .replace(/\b(rephrases?|rephrased|rephrasing|rewords?|reworded|rewording)\b/g,
        function (m, _stem, offset, whole) {
          var before = whole.slice(0, offset);
          if (!before.trim() && !whole.slice(offset + m.length).trim())
            return m;
          if (/^(rephrase|reword)$/.test(m) &&
              /\b(a|an|the|this|that|your|my|his|her|their|good|accurate|careless|weak|strong) $/.test(before))
            return m;
          return /s$/.test(m) ? "paraphrases"
            : /ed$/.test(m) ? "paraphrased"
            : /ing$/.test(m) ? "paraphrasing" : "paraphrase";
        })
      /* "advice" (d64) and "recommendation" (d144) are taught with
         the identical gloss 建议 in parallel stored examples
         ("take his advice" / "Her recommendation is that the
         course be shortened", plus "I will send the recommendation
         now"), but typing one where the other is stored graded
         wrong. Only the noun folds: plural "recommendations" and
         the countable "a recommendation" both meet uncountable
         "advice"; the verbs "advise"/"recommend" stay distinct
         ("recommend a course" is not "advise a course"). */
      .replace(/\ba recommendations?\b/g, "advice")
      .replace(/\brecommendations\b/g, "advice")
      .replace(/\brecommendation\b/g, "advice")
      /* "suggest" (d65/d104 建议, "She suggested that we leave
         early", "He suggested leaving earlier") and "recommend"
         (d45 推荐, "What do you recommend today?") take the same
         propose frames (noun / gerund / that-clause), but swapping
         them graded wrong. Only that sense folds, tense preserved:
         the indicate sense (d138/d139 "The data suggest a link",
         "Studies suggest that sleep improves memory", evidence /
         results / source / phrase subjects) and the bare terms
         stay distinct. */
      .replace(/\b(recommend|recommends|recommended|recommending)\b/g,
        function (m, verb, offset, whole) {
          var before = whole.slice(0, offset);
          if (!before.trim() && !whole.slice(offset + m.length).trim())
            return m;
          if (/\b(data|evidence|results?|studies|study|research|findings|source|phrase|word|text|figures?|trend|pattern)( [a-z]+ly)? $/.test(before))
            return m;
          if (/\buses? [a-z]+ to $/.test(before)) return m;
          return { recommend: "suggest", recommends: "suggests",
            recommended: "suggested", recommending: "suggesting" }[verb];
        })
      /* "discipline" (d125 纪律；自律, "Good discipline creates a
         calm environment for learning", "both methods require
         discipline and regular practice") and "self-discipline"
         (d164 自律, "Online study demands considerable
         self-discipline", "it requires self-discipline") are the
         same self-control noun in those frames, but swapping them
         graded wrong. Only the self-control frames fold (require /
         demand / need / build / develop / lack / show + optional
         considerable/great/strong/real/much/more/good, and
         good/considerable/great + self discipline): the imposed
         sense ("strict discipline", "balance discipline with
         student freedom"), the subject sense ("academic
         discipline"), the verb and the bare terms stay distinct. */
      .replace(/\b(require|requires|required|requiring|demand|demands|demanded|need|needs|needed|build|builds|building|develop|develops|developing|lack|lacks|lacking|show|shows|showing) (considerable |great |strong |real |much |more |good )?self discipline\b/g,
        "$1 $2discipline")
      .replace(/\b(good|considerable|great) self discipline\b/g,
        "$1 discipline")
      /* "argument" (d111 论点；争论, "His argument was clear and
         logical", "That is a strong argument") and "thesis"
         (d112 论点；论文, "Your thesis should appear in the first
         paragraph", "your thesis must be clear in one sentence")
         are the same claim noun in those frames, but swapping
         them graded wrong. Only the claim frames fold (strong /
         fair / clear / compelling / main / central / logical /
         convincing + thesis, and possessive or "the" + thesis +
         was/is/should/must/appears/seems): the quarrel sense
         ("a loud argument", "both sides of the argument"), the
         dissertation sense ("submitted her thesis") and the bare
         terms stay distinct. */
      .replace(/\b(strong|fair|clear|compelling|main|central|logical|convincing) thesis\b/g,
        "$1 argument")
      .replace(/\b(my|your|his|her|their|our|the) thesis (was|is|should|must|appears|seems)\b/g,
        "$1 argument $2")
      /* "pause" (d96 停顿, "A short pause is better than silence",
         "speaking without long pauses") and "hesitation" (d176
         犹豫；停顿, "Long hesitation breaks fluency") are the same
         speaking-stop noun in those frames, but swapping them
         graded wrong. Only the noun frames fold (short/long/brief/
         frequent/repeated + hesitation(s), a/the/another +
         hesitation, without + hesitation(s)): the verb "pause the
         recording / she paused", "showed no hesitation" and the
         bare terms stay distinct. */
      .replace(/\b(short|long|brief|frequent|repeated) hesitations?\b/g,
        function (m, adj) {
          return adj + (m.endsWith("s") ? " pauses" : " pause");
        })
      .replace(/\b(a|the|another) hesitation\b(?! to\b)/g, "$1 pause")
      .replace(/\bwithout hesitations?\b/g, function (m) {
        return m.endsWith("s") ? "without pauses" : "without pause";
      })
      /* "outline" (d112 提纲, "Write an outline before you start")
         and "plan" (d175 计划；提纲, "A five-minute plan saves
         rewriting time") are the same essay-planning noun in those
         frames, but swapping them graded wrong. Only the writing
         frames fold (essay/writing/5 minute + plan(s), write/make/
         draft/prepare + a/the/your/my + plan + before you start/
         write or before writing, and a/the/your/my + plan + before
         you start/write, before writing or saves rewriting): the
         general sense ("a plan for the weekend", "write a plan for
         the weekend"), the verb "plan to travel" and the bare terms
         stay distinct. */
      .replace(/\b(essay|writing|5 minute|five minute) plans?\b/g,
        function (m, kind) {
          return kind + (m.endsWith("s") ? " outlines" : " outline");
        })
      .replace(/\b(write|writes|wrote|make|makes|made|draft|drafts|drafted|prepare|prepares|prepared) (a|an|the|your|my) plan (before you (?:start|write)|before writing)\b/g,
        function (m, verb, det, tail) {
          return verb + " " + (det === "a" || det === "an" ? "an" : det) +
            " outline " + tail;
        })
      .replace(/\b(a|an|the|your|my) plan (before you (?:start|write)|before writing|saves rewriting)\b/g,
        function (m, det, tail) {
          return (det === "a" || det === "an" ? "an" : det) +
            " outline " + tail;
        })
      /* "progress" (d60/d88/d100 进步， "You have made great
         progress in English") and "improvement" (d107 改善；进步，
         "We need an improvement in public transport") are the same
         getting-better noun in those frames, but swapping them
         graded wrong. Only the progress frames fold (made/show/
         see + optional size adjective + improvement(s), need an
         improvement, a big/great improvement, sentence-initial
         "Improvement is easier to see"): "a progress" (wrong
         article), "home improvements", "improvement plan" and the
         bare terms stay distinct. */
      .replace(/\b(made|make|makes|making|showed|shows|show|showing|seen|see|saw|sees) ((?:great|good|real|steady|rapid|significant|considerable|much|some|little|no|big|huge) )?improvements?\b/g,
        function (m, verb, adj) {
          return verb + " " + (adj || "") + "progress";
        })
      .replace(/\b(need|needs|needed) an improvement\b/g, "$1 progress")
      .replace(/\ba (big|great|huge|significant|real) improvement\b/g,
        "$1 progress")
      .replace(/^improvement (?=is easier to see\b)/, "progress ")
      /* "accountability" (d122 问责；责任, "Accountability means
         someone must answer for harmful decisions") and
         "responsibility" (d165 责任, "Responsibility should be
         shared by families and the state") are the same shared-duty
         noun in those frames, but swapping them graded wrong. Only
         the sentence-initial definition/shared-duty frames and
         "shared responsibility" fold; "take responsibility", "a
         sense of responsibility" and the bare terms stay distinct. */
      .replace(/^responsibility (?=means\b|(?:should|must|needs to|has to) be shared\b|is shared\b)/,
        "accountability ")
      .replace(/\bshared responsibility\b/g, "shared accountability")
      /* "put off" (d98, 推迟） and "postpone" (d103, same gloss)
         are the same transitive verb in parallel stored examples
         ("Do not put off your homework" / "The meeting had to be
         postponed", quiz "put off until Friday"), but typing one
         where the other is stored graded wrong. Every postpone
         form folds onto the phrasal verb, and a split pronoun
         ("put it off") rejoins so it meets "postpone it";
         "cancel" （取消） and the noun "postponement" stay
         distinct. */
      .replace(/\bpostpon(e|es|ed|ing)\b/g, function (m, suf) {
        return suf === "es" ? "puts off"
          : suf === "ing" ? "putting off" : "put off";
      })
      .replace(/\b(put|puts|putting) (it|this|that|them) off\b/g,
        "$1 off $2")
      /* "turn down" (d98 拒绝；调低, "She turned down the job
         offer", reading "turned down a place at a music school")
         and "refuse" (d104 拒绝） are the same reject verb before
         a noun object, but typing one where the other is stored
         graded wrong. Only the determiner-object form folds
         (split "turned the offer down" included); "refuse to
         answer" takes a to-infinitive "turn down" cannot take,
         volume "turn down the music" and literal "turn down the
         road" are the other senses, and the bare terms keep the
         调低 nuance, so all of those stay distinct. */
      .replace(/\b(turn|turns|turned|turning) down (?=(?:a|an|the|this|that|his|her|their|my|your|our) ([a-z]+)(?: ([a-z]+))?)/g,
        function (m, verb, w1, w2) {
          var other = /^(music|radio|tv|television|volume|heat|heating|light|lights|sound|road|street|lane|path|alley|corner)$/;
          if (other.test(w1) || (w2 && other.test(w2))) return m;
          var map = { turn: "refuse", turns: "refuses",
                      turned: "refused", turning: "refusing" };
          return map[verb] + " ";
        })
      .replace(/\b(turn|turns|turned|turning) ((?:a|an|the|this|that|his|her|their|my|your|our) ([a-z]+)(?: ([a-z]+))?) down\b/g,
        function (m, verb, obj, w1, w2) {
          var other = /^(music|radio|tv|television|volume|heat|heating|light|lights|sound|road|street|lane|path|alley|corner)$/;
          if (other.test(w1) || (w2 && other.test(w2))) return m;
          var map = { turn: "refuse", turns: "refuses",
                      turned: "refused", turning: "refusing" };
          return map[verb] + " " + obj;
        })
      /* "give up smoking" (d77, 戒烟, "He gave up smoking last
         year") and "quit" before an -ing object ("quit smoking /
         trying / drinking") are the same verb, but typing one
         where the other is stored graded wrong. Only the -ing
         object folds: bare "give up" / "quit", "give up hope"
         and "give up his seat" (surrender senses quit cannot
         take) stay distinct. "quit" is both base and past, so
         its tense is read off the word before it (to/modal/do/
         not/never or sentence start = base "give up"; he/she/it
         or a plain subject = past "gave up") instead of folding
         give/gave together and accepting a tense change. */
      .replace(/\bquits (?=[a-z]+ing\b)/g, "gives up ")
      .replace(/\bquitting (?=[a-z]+ing\b)/g, "giving up ")
      .replace(/\bquit (?=[a-z]+ing\b)/g, function (m, offset, whole) {
        var prev = whole.slice(0, offset).trim().split(" ").pop() || "";
        if (/^(has|have|had)$/.test(prev)) return "given up ";
        return !prev || /^(to|will|would|can|could|shall|should|may|might|must|do|does|did|not|never|please)$/.test(prev)
          ? "give up " : "gave up ";
      })
      /* "mock exam" (d140) and "mock test" (d179) are taught with
         the identical gloss 模拟考试 in parallel stored examples
         ("A mock exam reveals timing problems", "Take two full
         mock tests under timed conditions"), but typing one where
         the other is stored graded wrong. Only the "mock" phrase
         folds, plural included; a bare "test"/"exam" and "the real
         test" stay distinct. */
      .replace(/\bmock tests?\b/g, function (m) {
        return m === "mock tests" ? "mock exams" : "mock exam";
      })
      /* "gist" (d153 大意, "Write the gist in three or four
         words", "skim each paragraph for its gist") and "main
         idea" (d174 主旨；大意, "Match each paragraph with its
         main idea", "Skim the text first to get the main idea")
         name the same thing in reading/writing sentences, but
         typing one where the other is stored graded wrong. Only
         the determiner-led phrase folds; the bare terms (the
         quiz asks "main idea" / "gist" as vocabulary) and a
         plain "idea" stay distinct. */
      .replace(/\b(the|its|this|that|each|one) main idea\b/g, "$1 gist")
      /* "journalist" (d51) and "reporter" (d80) are taught with the
         identical gloss 记者 in parallel stored examples ("The
         journalist asked the mayor some questions", "The reporter
         asked difficult questions"), but typing one where the other
         is stored graded wrong. The noun folds, plural included;
         "editor" and other newsroom roles stay distinct. */
      .replace(/\breporters?\b/g, function (m) {
        return m === "reporters" ? "journalists" : "journalist";
      })
      /* "lucky" (d54) and "fortunate" (d101) are taught with the
         identical gloss 幸运的 in parallel stored examples ("Red is
         a lucky colour in China", "We were fortunate to find a taxi
         so late"), but typing one where the other is stored graded
         wrong. Only the adjective folds; "fortunately" (d101/d138,
         where d138 asks about that exact word) and "unlucky" stay
         distinct. */
      .replace(/\bfortunate\b/g, "lucky")
      /* "goal" (d48/d100/d140) and "target" (d123) are taught with
         the identical gloss 目标 in parallel stored examples ("Set
         a clear goal for next month", "The city set a target to
         halve emissions"), but typing one where the other is stored
         graded wrong. Only the noun folds: a determiner/possessive/
         adjective directly before it, a plural after a quantifier,
         or the bare word. Verb "target" （针对： "policy should
         target unwanted sound", "he targets ...") and the modifier
         in "target performance" stay distinct. */
      .replace(/\b(a|an|the|my|your|his|her|its|our|their|this|that|these|those|each|every|clear|main|new|first|long term|short term) targets?\b/g,
        function (m, pre) {
          return pre + " " + (m.endsWith("targets") ? "goals" : "goal");
        })
      .replace(/\b(two|three|four|five|both|all|several|many) targets\b/g,
        "$1 goals")
      .replace(/^targets?$/, function (m) {
        return m === "targets" ? "goals" : "goal";
      })
      /* "result" (d90) and "outcome" (d101) are taught with the
         identical gloss 结果 in parallel stored examples ("As a
         result, fewer people drive to work" / "The outcome could
         have been very different"), but typing one where the other
         is stored graded wrong. Only the noun folds, plural and
         the a/an article included; the fixed phrase "as a result"
         never accepts "as an outcome", and verb "result in/from"
         stays distinct. */
      .replace(/\b(as )?an outcome\b/g, function (m, as) {
        return as ? m : "a result";
      })
      .replace(/\boutcomes?\b/g, function (m) {
        return m === "outcomes" ? "results" : "result";
      })
      /* "hypothesis" (d108/d141) and "assumption" (d111/d138) are
         taught with the identical gloss 假设 in parallel stored
         examples ("Our hypothesis is that sleep improves memory" /
         "Question the assumption that growth is always good"), but
         typing one where the other is stored graded wrong. The noun
         folds, plural included; verb "assume" and adjective
         "hypothetical" stay distinct. */
      .replace(/\ban assumption\b/g, "a hypothesis")
      .replace(/\bassumptions?\b/g, function (m) {
        return m === "assumptions" ? "hypotheses" : "hypothesis";
      })
      /* "perspective" (d111/d132/d142/d162, 视角；观点), "point of
         view" (d72/d133, 视角） and "viewpoint" (d111/d127, 观点；
         视角） are taught as the same noun in parallel stored
         examples ("from different perspectives" / "A child's point
         of view" / "more than one viewpoint"), but typing one where
         another is stored graded wrong. All fold to "perspective",
         plural included; the earlier "from my point of view /
         viewpoint" opener still folds to "in my opinion" first, and
         a bare "view"/"opinion" stays distinct. */
      .replace(/\bpoints of view\b/g, "perspectives")
      .replace(/\bpoint of view\b/g, "perspective")
      .replace(/\bviewpoints?\b/g, function (m) {
        return m === "viewpoints" ? "perspectives" : "perspective";
      })
      /* "opinion" (d96, 观点） and "viewpoint" (d111, 观点） are the
         same noun after a possessive / "different" / "personal" /
         "official" ("respect different opinions", "a reason for
         your opinion", "B's viewpoint", "my own opinion",
         "official opinion", "personal opinion" are all stored),
         but swapping them there graded wrong. Fold those guarded
         forms to "perspective" too, meeting the viewpoint fold
         above. The determiner slots were still missing: the stored
         "more than one viewpoint" (d127), "who holds which
         opinion" and "the opinion is clear" all rejected the other
         word, so one/another/each/which/same/single/this/that/the
         and "an opinion" (= "a viewpoint") fold too. The
         fact/opinion distinction ("distinguish fact from
         opinion", "summarise without opinion"), bare
         "opinion"/"viewpoint", the fixed openers "in my opinion"
         and "in the opinion of" (so "in my viewpoint" stays
         wrong), the modifier in "opinion essay/poll" and the
         ungrammatical "a opinion" never fold. */
      .replace(/\ban opinion\b(?!\s+(?:essay|essays|poll|polls)\b)/g,
        "a perspective")
      .replace(/\bopinions?\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset).trim().split(" ");
        var prev = before[before.length - 1] || "";
        var prev2 = before[before.length - 2] || "";
        var next = whole.slice(offset + m.length).trim().split(" ")[0] || "";
        if (/^(?:essay|essays|poll|polls)$/.test(next)) return m;
        var guarded = /^(?:my|your|his|her|their|our|its|own|different|personal|official|one|another|each|every|which|same|single|this|that|the)$/.test(prev)
          || /'s$/.test(prev);
        if (!guarded) return m;
        if (prev === "my" && prev2 === "in") return m;
        if (prev === "the" && prev2 === "in") return m;
        return m === "opinions" ? "perspectives" : "perspective";
      })
      /* "pupil" (d78, （中小学）学生 "The class has thirty pupils")
         and "student" (d1, 学生 "There are thirty students in my
         class", "How many students are there?") are the same class
         headcount after a number / "many", but typing one where the
         other is stored graded wrong. Only that counted plural
         folds: the bare terms keep their gloss distinction, and
         singular "I am a student" never takes "pupil" for an adult
         learner, so neither of those folds. */
      .replace(/\bpupils\b/g, function (m, offset, whole) {
        var before = whole.slice(0, offset).trim().split(" ");
        var prev = before[before.length - 1] || "";
        var counted = /^\d+$/.test(prev)
          || /^(?:many|several|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)$/.test(prev);
        return counted ? "students" : m;
      })
      /* "call" (d19, 打电话 "Call me when you get home") and
         "ring" (d33, 响铃；打电话） are the same phone verb with a
         person/place object in British use ("Ring me when you get
         home", "Mum rang me at nine", "ring me back" for d58
         "call me back", "ring the office"), but typing one where
         the other is stored graded wrong. Only the object use
         folds (pronoun, "back", or determiner + noun): the sound
         sense stays distinct, so the bare terms, "the doorbell
         rang", "when does the alarm clock ring" and "ring the
         bell" never fold, and noun "video call" is untouched. */
      .replace(/\b(give|gave|giving) (me|you|him|her|us|them) a ring\b/g,
        "$1 $2 a call")
      .replace(/\b(rings|ring|rang|ringing|rung) (?=(?:me|you|him|her|us|them|back)\b|(?:the|a|an|my|your|his|her|our|their) (?!(?:bell|alarm|doorbell|phone)\b)[a-z])/g,
        function (m, verb) {
          return { ring: "call", rings: "calls", rang: "called",
            ringing: "calling", rung: "called" }[verb] + " ";
        })
      /* "like" (d23, 喜欢 "I like tea without sugar", "I like
         swimming") and "enjoy" (d23, 享受；喜欢 "I enjoy dancing
         too", "I enjoy singing while I cook", d67 "I enjoy
         learning English every day", d70 "I like my job" vs d166
         "I quite enjoy my job") are the same verb with a noun or
         -ing object, but typing one where the other is stored
         graded wrong. Only that object use folds (enjoy forms to
         the matching like forms): the bare terms keep their gloss
         distinction, sentence-initial imperative "Enjoy your
         dinner!" never takes "like", reflexive "enjoy yourself"
         (= have fun) is not "like yourself", "enjoy to swim" is
         ungrammatical and stays wrong, and "I would enjoy ..."
         (pleasure) is not "I would like ..." (want), so a
         preceding "would"/"please" blocks the fold. Prepositional
         "like" (weather like, words like) is untouched. */
      .replace(/(^| )([a-z']+ )?(enjoy|enjoys|enjoyed|enjoying) (?!(?:to|yourself|yourselves|himself|herself|itself|myself|ourselves|themselves|oneself|very|really|quite|so|too|much|more|most|less|today|tomorrow|tonight|yesterday|now|then|here|there|greatly)\b)(?=[a-z])/g,
        function (m, sp, pre, verb) {
          if (!pre || /^(?:would|please) $/.test(pre)) return m;
          var map = { enjoy: "like", enjoys: "likes",
                      enjoyed: "liked", enjoying: "liking" };
          return sp + pre + map[verb] + " ";
        })
      /* "congestion" (d121) and "heavy traffic" (d172) are taught
         with the same gloss 交通拥堵 in parallel stored examples
         ("Traffic congestion wastes time..." / "Heavy traffic
         delays buses...", dictation "reduce congestion in growing
         cities"), but typing one where the other is stored graded
         wrong. Both phrases fold to "congestion"; the fixed
         compounds "congestion charge(s)/charging" (d163/d170) and
         "heavy traffic jam" are not interchangeable, so a following
         charge/jam word blocks the heavy-traffic fold and bare
         "traffic"/"heavy" stay distinct. */
      .replace(/\btraffic congestion\b/g, "congestion")
      .replace(/\bheavy traffic\b(?! (?:charge|charges|charging|jam|jams)\b)/g,
        "congestion")
      /* "usually" (d24/d39, 通常） and "generally" (d139, 通常；
         大体上） are taught with the same gloss in parallel stored
         examples ("We usually have dinner at seven." / "People
         generally prefer shorter journeys.", "City hotels are
         usually more expensive." / "Prevention is generally
         cheaper than treatment."), but typing one where the other
         is stored graded wrong. "generally" folds to "usually";
         the fixed opener "generally speaking" is not
         interchangeable, so a following "speaking" blocks the fold,
         and other frequency adverbs (sometimes/always) stay
         distinct. */
      .replace(/\bgenerally\b(?! speaking\b)/g, "usually")
      /* "kind of" and "sort of" are taught together in d96 with the
         same gloss 有点儿 in parallel stored examples ("The film
         was kind of boring." / "I sort of agree with you.", plus
         "What kind of books do you read?"), but typing one where
         the other is stored graded wrong. "sort(s) of" folds to
         "kind(s) of"; the adjective use "It was kind of you to
         help me." is not interchangeable, so "sort of" before a
         person pronoun (you/him/her/them/me/us) never folds and
         stays wrong, and bare "kind"/"sort" stay distinct. */
      .replace(/\bsorts of\b/g, "kinds of")
      .replace(/\bsort of\b(?! (?:you|him|her|them|me|us)\b)/g, "kind of")
      /* "admit" (d104, 承认） and "concede" (d116/d161, 承认（对方
         有理）) are taught with the same gloss in parallel stored
         that-clauses ("She admitted that she had made a mistake." /
         "I concede that costs are a problem."), but typing one where
         the other is stored graded wrong. Only the that-clause folds
         (every verb form), so "admitted to hospital", "admit doing"
         and "admittedly" stay distinct. */
      .replace(/\bconcede(s|d)? that\b/g, function (m, suf) {
        return (suf === "s" ? "admits" : suf === "d" ? "admitted" : "admit") + " that";
      })
      .replace(/\bconceding that\b/g, "admitting that")
      /* "schedule" (d149/d178, 时间表） and "timetable" (d173,
         时间表） are taught with the same gloss in parallel stored
         examples ("The schedule shows buses every twenty minutes."
         / "Check the timetable for room changes." / "Follow your
         schedule even under pressure."), but typing one where the
         other is stored graded wrong. Only the noun folds (plural
         and the two-word "time table" included), so the verb
         "timetabled the meeting" and the maths "times table"
         stay distinct. */
      .replace(/\btime tables\b/g, "schedules")
      .replace(/\btime table\b/g, "schedule")
      .replace(/\btimetables?\b/g, function (m) {
        return m === "timetables" ? "schedules" : "schedule";
      })
      /* "title" (d95/d153, 标题）, "heading" (d153, 标题） and
         "headline" (d127, 标题） are taught with the same gloss in
         parallel stored examples ("The title tells you the topic."
         / "This heading covers the whole paragraph" / "The
         headline says it will rain."), and the quiz prompts give
         only 标题 with no context to pick between them, but typing
         one where another is stored graded wrong. Only the noun
         folds, plural included; verb "heading home/to ..." （前往）
         and "titled" stay distinct. */
      .replace(/\bheadings\b/g, "titles")
      .replace(/\bheading\b(?! (?:home|to|for|towards|toward|back|out|into|north|south|east|west)\b)/g,
        "title")
      .replace(/\bheadlines?\b/g, function (m) {
        return m === "headlines" ? "titles" : "title";
      })
      /* "method" (d108, 方法） and "approach" (d141, 方法；途径） are
         taught in parallel stored examples ("This method is cheaper
         and faster." / "A different approach may solve the problem
         faster."), but typing one where the other is stored graded
         wrong. Only the noun folds, plural included; the verb
         "approach the city / he approaches the problem" (object
         follows, or a modal/subject precedes), "approached /
         approaching" and the fixed "approach to learning" (method
         takes of/for, never to) stay distinct. */
      .replace(/\bapproaches\b(?![ ](?:to|the|a|an|this|that|these|those|it|him|her|them|me|us|you)\b)/g,
        "methods")
      .replace(/(^| )approach\b(?![ ](?:to|the|a|an|this|that|these|those|it|him|her|them|me|us|you)\b)/g,
        function (m, sp, offset, whole) {
          if (/(?:^| )(?:to|will|would|can|could|may|might|must|should|do|does|did|i|you|he|she|we|they|it) $/
              .test(whole.slice(0, offset + sp.length)))
            return m;
          return sp + "method";
        })
      /* "disadvantage" (d72/d164, 缺点；劣势) and "drawback" (d162,
         缺点；不利之处) are taught in parallel stored examples
         ("The main disadvantage is the noise." / "A major drawback
         is the cost of childcare.", plus stored quiz answers
         "benefits and drawbacks" and "the advantages outweigh the
         disadvantages"), but typing one where the other is stored
         graded wrong. Drawback is only ever this noun, so it folds
         outright, plural included. */
      .replace(/\bdrawbacks?\b/g, function (m) {
        return m === "drawbacks" ? "disadvantages" : "disadvantage";
      })
      /* Contrast "whereas" (d111/d143/d158/d170, 而；然而） and
         contrast "while" (d114/d161, 而；当……时） are taught as
         interchangeable — the d111 pattern hint says 换 while 对比，
         d114 says 换 whereas, and the d111 fill already accepts
         both — but typing one where the other is stored ("sleep
         matters while some students ignore it", "Whereas cities
         offer jobs, villages offer peace") graded wrong. Whereas
         is only ever the contrast connector, so it folds to
         "while" (whilst already folds there in CANON); temporal
         while stays itself because a whereas typed into a
         temporal clause ("whereas I was cooking", "whereas you
         repair a weakness", "whereas it charges", "whereas
         listening") is wrong usage and must not meet the stored
         temporal sentence, so those clause shapes never fold.
         Bare "whereas"/"while" and mentioning the word
         ("comparisons with whereas ...") stay distinct. */
      .replace(/\bwhereas\b/g, function (m, offset, whole) {
        var rest = whole.slice(offset + m.length);
        if (!/^ [a-z0-9]/.test(rest)) return m;
        if (/\b(?:with|about) $/.test(whole.slice(0, offset))) return m;
        if (/^ [a-z]+ing\b/.test(rest)) return m;
        if (/^ (?:i|you|he|she|we|they|it) (?:was|were|is|are) [a-z]+ing\b/
            .test(rest)) return m;
        if (/^ (?:i|you|we) [a-z]/.test(rest)) return m;
        if (/^ it (?!is\b|was\b)[a-z]/.test(rest)) return m;
        if (/^ (?:memory is fresh|people do|a dangerous person is)\b/
            .test(rest)) return m;
        return "while";
      })
      /* "deal with" (d90) and "handle" (d103) are taught with the
         identical gloss 处理；应对 in parallel stored examples ("How
         do you deal with stress?" / "Complaints should be handled
         politely.", plus the stored quiz answer "This problem should
         be handled seriously."), but typing one where the other is
         stored graded wrong. The verb forms fold to "handle"
         (deals/dealt/dealing with -> handles/handled/handling, so
         the passive "be dealt with" meets "be handled"); the noun
         "a deal with ..." （交易， d74 "They made a deal with a local
         company.") and "handle with care" stay distinct. */
      .replace(/(^| )([a-z']+ )?(deal|deals|dealt|dealing) with\b/g,
        function (m, sp, pre, verb) {
          if (verb === "deal" && pre &&
              /^(a|an|the|this|that|great|good|big|new|better|best) $/.test(pre))
            return m;
          if (verb === "deals" && pre &&
              /^(the|these|those|trade|business) $/.test(pre))
            return m;
          var map = { deal: "handle", deals: "handles",
                      dealt: "handled", dealing: "handling" };
          return sp + (pre || "") + map[verb];
        })
      /* "tackle" and "address" are taught side by side in d113 and
         again in d163 with the identical gloss 处理；应对（问题） in
         parallel stored examples ("Governments must tackle air
         pollution" / "We need to address the housing shortage",
         "Cities must tackle air pollution at its source" /
         "Schools can address the shortage"), but typing one where
         the other is stored graded wrong. Only the verb folds,
         and only with a problem-like object (determiner/pronoun
         phrase or a bare problem noun) or in the passive; the
         noun "address" （地址， d83 "tell your address"), speaking
         to an audience, and addressing a letter stay distinct.
         All four 处理；应对 verbs are one set, though: deal with /
         handle (above) and tackle / address used to fold only in
         pairs, so "handle air pollution", "deal with air
         pollution", "tackle stress" (d90) or "complaints should
         be tackled/addressed" (d103) still graded wrong. Both
         now fold onto "handle" under the same object guard
         (stress/complaints are the stored deal-with/handle
         objects), so every cross swap meets; bare "tackle" folds
         like bare "deal with", bare "address" never does （地址）. */
      .replace(/^tackle$/, "handle")
      .replace(/\b(addressing|addresses|addressed|address|tackling|tackles|tackled|tackle) (?!(?:the|a|an) (?:audience|crowd|meeting|conference|class|public|nation|committee|board|letter|envelope|package)\b)(?=(?:the|a|an|this|that|these|those|one|it|them|poverty|pollution|air|crime|unemployment|inequality|homelessness|corruption|traffic|congestion|waste|emissions|hunger|disease|climate|shortage|problems?|issues?|question|counterargument|stress|anxiety|pressure|complaints)\b)/g,
        function (m, form) {
          return /ing$/.test(form) ? "handling "
            : /(?:es|s)$/.test(form) && form !== "address" &&
              form !== "tackle" ? "handles "
            : /ed$/.test(form) ? "handled " : "handle ";
        })
      .replace(/\b(be|is|are|was|were|been|being) (?:addressed|tackled)\b(?! to\b)/g,
        "$1 handled")
      /* "cope with" (d118 应对 "Exercise helps people cope with
         anxiety", pattern "cope with + 压力/问题") is the same
         处理；应对 verb set as deal with / handle / tackle /
         address above, but it never folded: "deal with anxiety",
         "handle stress" or "tackle stress" where cope with is
         stored (and vice versa) graded wrong. Only "cope with"
         before a problem-like object folds onto "handle", every
         verb form included, plus the bare term like bare tackle /
         deal with; "cope" without "with" ("People who cope
         well") and the passive ("be coped with politely", where
         no problem object follows) stay distinct. */
      .replace(/^cope(?: with)?$/, "handle")
      .replace(/\b(coping|copes|coped|cope) with (?=(?:the|a|an|this|that|these|those|one|it|them|him|her|stress|anxiety|pressure|poverty|pollution|crime|unemployment|inequality|homelessness|corruption|traffic|congestion|waste|emissions|hunger|disease|climate|shortage|problems?|issues?|question|complaints|changes?|loss|grief|pain|illness)\b)/g,
        function (m, form) {
          return form === "coping" ? "handling "
            : form === "copes" ? "handles "
            : form === "coped" ? "handled " : "handle ";
        })
      /* "solve" (d90 解决 "Can you solve this maths problem?",
         stored quiz "Everyone should try harder to solve it") and
         "tackle" (d163 应对；解决（问题） "Cities must tackle air
         pollution at its source") share the 解决 gloss in problem
         frames, but typing one where the other is stored graded
         wrong. Solve folds onto "handle" under the same
         problem-like object guard as tackle/address above, so
         every cross swap meets; "solve for x" and the noun
         "problem-solving" take no such object and stay distinct.
         Bare "solve" folds like bare "tackle". */
      .replace(/^solve$/, "handle")
      .replace(/\b(solving|solves|solved|solve) (?=(?:the|a|an|this|that|these|those|one|it|them|poverty|pollution|air|crime|unemployment|inequality|homelessness|corruption|traffic|congestion|waste|emissions|hunger|disease|climate|shortage|problems?|issues?|question|counterargument|stress|anxiety|pressure|complaints)\b)/g,
        function (m, form) {
          return form === "solving" ? "handling "
            : form === "solves" ? "handles "
            : form === "solved" ? "handled " : "handle ";
        })
      .replace(/\b(be|is|are|was|were|been|being) solved\b(?! to\b)/g,
        "$1 handled")
      /* "transform" (d135) and "convert" (d169) are taught with the
         identical gloss 转换 in parallel "X into Y" examples ("You
         can transform an active sentence into a passive one" /
         "Convert the verb into a noun"), but typing one where the
         other is stored graded wrong. Only the "into" construction
         folds, every verb form included, so the passive "was
         converted into flats" meets "was transformed into flats";
         transform = 改变 ("Automation has transformed factories")
         and convert = 换算 ("convert honestly") take no "into" and
         stay distinct. */
      .replace(/\bconvert(s|ed|ing)?\b(?=(?: [a-z']+){0,6} into\b)/g,
        function (m, suf) {
          return suf === "s" ? "transforms"
            : suf === "ed" ? "transformed"
            : suf === "ing" ? "transforming" : "transform";
        })
      /* "increase" is taught as 增加；上涨 (d74/d90) and stored answers
         use both verbs for the same 上升 sentences ("The number of
         visitors rose dramatically" d109, "sales increased steadily"
         d175, "a significant increase in applications" d139), but
         typing one where the other is stored graded wrong. Only
         intransitive/noun rise folds onto increase — followed by an
         adverb, a preposition, a time word or nothing — so transitive
         misuse ("rise taxes"), the sun/moon rising, and "rise
         early/to power" stay distinct. */
      .replace(/^rise$/, "increase")
      .replace(/(^| )(rise|rises|rose|risen|rising)\b(?= (?:dramatically|steadily|sharply|significantly|gradually|rapidly|slowly|slightly|considerably|faster|more|again|by|over|to|in|from|during|between|above|below|last|this|every|and|whereas|while)\b|$)/g,
        function (m, sp, verb, offset, whole) {
          if (/\b(?:sun|moon) $/.test(whole.slice(0, offset + sp.length)))
            return m;
          if (/^ to (?:power|fame|prominence)\b/.test(whole.slice(offset + m.length)))
            return m;
          var map = { rise: "increase", rises: "increases",
                      rose: "increased", risen: "increased",
                      rising: "increasing" };
          return sp + map[verb];
        })
      /* Mirror image: "decrease" (d74 减少；下降), "decline" (d109
         下降；衰退, "decline sharply" d156) and trend "fall" (d115
         下降, "Prices fell by 10%") are taught for the same 下降
         sentences, but typing one where another is stored graded
         wrong. Only intransitive trend forms fold onto decrease —
         followed by an adverb, a preposition, a time word or
         nothing — so physical fall ("fell off the table" d33,
         "fall asleep", "in the fall", "fall in love"), refusing
         ("declined the invitation") and transitive misuse
         ("declined taxes") stay distinct. Bare "fall" never folds:
         d33 teaches it as 落下；摔倒. The noun "a fall in prices"
         folds only with its "in" complement. */
      .replace(/^decline$/, "decrease")
      .replace(/(^| )(decline|declines|declined|declining)\b(?= (?:dramatically|steadily|sharply|significantly|gradually|rapidly|slowly|slightly|considerably|faster|more|again|by|over|in|of|from|during|between|above|below|last|this|every|and|whereas|while|when|after|before)\b|$)/g,
        function (m, sp, verb) {
          var map = { decline: "decrease", declines: "decreases",
                      declined: "decreased", declining: "decreasing" };
          return sp + map[verb];
        })
      .replace(/\b(a|the) (sharp |steep |gradual |steady |significant |slight |big |large |small )?fall in\b(?! love\b)/g,
        "$1 $2decrease in")
      .replace(/(^| )(fall|falls|fell|fallen|falling)\b(?= (?:dramatically|steadily|sharply|significantly|gradually|rapidly|slowly|slightly|considerably|faster|more|again|by|over|in|from|during|between|above|below|last|this|every|and|whereas|while|when|after|before)\b|$)/g,
        function (m, sp, verb, offset, whole) {
          if (whole === verb) return m; /* bare fall = d33 落下 */
          if (/\b(?:a|an|the) $/.test(whole.slice(0, offset + sp.length)))
            return m;
          if (/^ in love\b/.test(whole.slice(offset + m.length)))
            return m;
          var map = { fall: "decrease", falls: "decreases",
                      fell: "decreased", fallen: "decreased",
                      falling: "decreasing" };
          return sp + map[verb];
        })
      /* Transitive twin of the trend fold above: "reduce" (d77/d90
         减少, "We should reduce plastic waste", pattern "We need to
         reduce costs") and "decrease" (d74 减少；下降) are taught
         with the same gloss, but typing one where the other is
         stored graded wrong in both directions. Reduce verb forms
         fold onto the agreeing decrease forms, and the noun phrase
         "a reduction in" (d107 pattern) onto "a decrease in"; the
         idioms "reduced to tears", "reduced form/circumstances"
         and the compound "waste reduction" stay distinct. */
      .replace(/^reduction$/, "decrease")
      .replace(/\b(reduction|reductions) in\b/g, function (m, noun) {
        return (noun === "reductions" ? "decreases" : "decrease") + " in";
      })
      .replace(/\b(reduce|reduces|reduced|reducing)\b(?= ([a-z]+)(?: ([a-z]+))?|$)/g,
        function (m, verb, next, next2) {
          if (verb === "reduced" &&
              (next === "form" || next === "circumstances" ||
               (next === "to" && next2 === "tears")))
            return m;
          var map = { reduce: "decrease", reduces: "decreases",
                      reduced: "decreased", reducing: "decreasing" };
          return map[verb];
        })
      /* "protect" (d49/d76 保护, quiz "We must protect the
         environment", "It is essential to protect personal data")
         and "preserve" (d130 保护；保存, "Recordings help preserve
         songs") share the gloss 保护, but typing one where the other
         is stored graded wrong. Preserve verb forms fold onto the
         agreeing protect forms; the pickling sense ("preserved
         food/fruit") and the jam noun ("preserves on toast", where
         a preposition follows) stay distinct. */
      .replace(/\b(preserve|preserves|preserved|preserving)\b(?= ([a-z]+)|$)/g,
        function (m, verb, next) {
          if ((verb === "preserved" || verb === "preserving") &&
              (next === "food" || next === "foods" || next === "fruit" ||
               next === "vegetables" || next === "meat" || next === "fish"))
            return m;
          if (verb === "preserves" && next &&
              (next === "on" || next === "in" || next === "with" ||
               next === "for" || next === "from"))
            return m;
          var map = { preserve: "protect", preserves: "protects",
                      preserved: "protected", preserving: "protecting" };
          return map[verb];
        })
      /* "stable" (d109 稳定的, "The number remained stable for five
         years", "Prices remain stable during the summer") and
         "consistent" (d180 一致的；稳定的, "Band 7 performance is
         consistent, not occasional", "Your stance must remain
         consistent from introduction to conclusion") share the gloss
         稳定的, but typing one where the other is stored graded
         wrong. Consistent folds onto stable; "consistent with ..."
         (与……一致, where "stable with" is wrong) stays distinct,
         and the adverbs consistently/stably never match. */
      .replace(/\bconsistent\b(?! with\b)/g, "stable")
      /* Chart sentences stored as "remained stable" (d109, "The
         number remained stable for five years", "Car ownership
         remained stable throughout the period") and "stayed the
         same" ("Then I describe what stayed the same") name the
         same flat trend, but typing one where the other is stored
         graded wrong, as did "remained unchanged" / "stays
         constant". Only remain/stay + stable/unchanged/constant/
         the same folds onto the remain form, tense agreeing, so
         "stayed home", a bare "the same book" / "a stable job"
         and a tense change stay distinct. */
      .replace(/\b(remain|remains|remained|remaining|stay|stays|stayed|staying) ((?:relatively|fairly|quite|broadly|generally|much) )?(?:stable|unchanged|constant|the same)\b/g,
        function (m, verb, adv) {
          var map = { stay: "remain", stays: "remains",
                      stayed: "remained", staying: "remaining" };
          return (map[verb] || verb) + " " + (adv || "") + "stable";
        })
      /* "customer" (d47 顾客；客户, "We answer customers' questions
         every day") and "client" (d74 客户, "We meet our clients
         every Monday") share the gloss 客户, but typing one where
         the other is stored graded wrong. Client(s) folds onto
         customer(s); the technical "client-side" (hyphen already a
         space here) and "clientele" never match. */
      .replace(/\bclients\b/g, "customers")
      .replace(/\bclient\b(?! side\b)/g, "customer")
      /* "depart" (d44 出发；离开, "Trains depart from this station
         every hour") and "leave" (d62 离开；落下, "He had left the
         office before six") are the same go-away verb, but typing
         one where the other is stored graded wrong. Only the
         go-away use folds, tense agreeing: before "from"/"for", a
         time adverbial, a place object, or clause-final after a
         subject; "leave me alone / leave a message" cannot take
         "depart", so those forms never fold, and the bare terms
         and "departure/department" stay distinct. */
      .replace(/\b(depart|departs|departed|departing)\b(?= (?:from|for|at|on|every|early|late|soon|tomorrow|today|tonight|now|then|before|after)\b| (?:the|this|that) (?:office|station|school|college|university|hospital|airport|hotel|building|room|city|town|village|country|house|home|platform|harbour|harbor|port)\b)/g,
        function (m, verb) {
          var map = { depart: "leave", departs: "leaves",
                      departed: "left", departing: "leaving" };
          return map[verb];
        })
      .replace(/([a-z']+) (depart|departs|departed|departing)$/g,
        function (m, pre, verb) {
          var map = { depart: "leave", departs: "leaves",
                      departed: "left", departing: "leaving" };
          return pre + " " + map[verb];
        })
      /* "topic" (d93 主题；话题, "Choose a topic you know well") and
         "theme" (d133 主题, "A central theme of the novel is the
         cost of ambition") share the gloss 主题, but typing one
         where the other is stored graded wrong. Theme(s) folds onto
         topic(s) inside a sentence; the fixed phrase "topic
         sentence" (主题句) cannot take "theme", so "theme sentence"
         never folds, and the bare terms stay distinct. */
      .replace(/([a-z']+) (themes?)\b(?! sentence\b)/g,
        function (m, pre, noun) {
          return pre + " " + (noun === "themes" ? "topics" : "topic");
        })
      .replace(/^themes?\b(?= (?:is|are|of)\b)/g, function (m) {
        return m === "themes" ? "topics" : "topic";
      })
      /* "interpret" (d141 解释；理解, "Students must interpret the
         chart, not merely copy it") and "explain" (d65 解释) share
         the gloss 解释, but typing explain before a chart/graph/
         table/data object graded wrong. Only that object frame
         folds (tense preserved); "explain why/how", "interpret
         why" and the bare terms stay distinct. */
      .replace(/\bexplain(s|ed|ing)?\b(?= (?:the|a|an|this|that|these|those) (?:[a-z]+ )?(?:chart|graph|table|data|figures?|results?|trend|diagram|map)s?\b)/g,
        function (m, suf) {
          return "interpret" + (suf || "");
        })
      /* "establish" (d141 确立；证实, "The study established a link
         between diet and mood") and "substantiate" (d161 证实；
         为…提供证据) share the gloss 证实, but typing substantiate
         before a link/connection object graded wrong. Only that
         object frame folds (tense preserved); "substantiate
         claims", "establish a school" and the bare terms stay
         distinct. */
      .replace(/\bsubstantiat(e|es|ed|ing)\b(?= (?:the|a|an|this|that|these|those) (?:[a-z]+ )?(?:link|connection|relationship|association)s?\b)/g,
        function (m, suf) {
          return { e: "establish", es: "establishes",
            ed: "established", ing: "establishing" }[suf];
        })
      /* "dramatic" (d109 显著的；剧烈的, "There was a dramatic
         increase in costs", "a dramatic decline") and "significant"
         (d117/d134/d164 显著的；重要的, "There was a significant
         increase in online sales") share the gloss 显著的 for trend
         nouns, but typing one where the other is stored graded
         wrong, as did "rose significantly" for stored "rose
         dramatically" (d109). Only the trend use folds: before
         increase/decline/rise/fall/drop/growth/change/difference,
         predicative after those nouns, and the adverb after a
         trend verb. "dramatic headline/force" (戏剧性的), "significant
         factor/role/problem/benefit" (重要的) and the bare terms
         stay distinct. */
      .replace(/\bdramatic\b(?= (?:increase|decrease|decline|rise|fall|drop|growth|change|difference)\b)/g,
        "significant")
      .replace(/\b(increase|decrease|decline|rise|fall|drop|growth|change|difference) (was|is|became|becomes) dramatic\b/g,
        "$1 $2 significant")
      .replace(/\b(rise|rises|rose|risen|increase|increases|increased|decline|declines|declined|fall|falls|fell|drop|drops|dropped|grow|grows|grew) dramatically\b/g,
        "$1 significantly")
      /* "important" (d36, 重要的, "Sleep is important for mental
         health", "You raise an important point") and "significant"
         in its 重要的 sense (d117/d134/d164, "Cost savings are
         significant for low-income families", "A significant factor
         is ...", "plays a significant role") are the same adjective,
         but typing one where the other is stored graded wrong.
         Only that sense folds, article included ("a significant
         factor" meets "an important factor"): attributive before a
         non-trend noun, predicative after a be-verb, and
         more/most significant. The magnitude sense before
         increase/decline/rise/fall/drop/growth/change/difference
         (显著增长, handled by the dramatic fold above),
         "significantly" and the bare terms (the quiz asks
         "significant" as vocabulary) stay distinct. Runs after
         the dramatic fold so "the difference was dramatic" still
         meets "the difference was significant/important". */
      .replace(/\ba significant\b(?= (?!increases?\b|decreases?\b|declines?\b|rises?\b|falls?\b|drops?\b|growth\b|changes?\b|differences?\b)[a-z])/g,
        "an important")
      .replace(/\bsignificant\b(?= (?!increases?\b|decreases?\b|declines?\b|rises?\b|falls?\b|drops?\b|growth\b|changes?\b|differences?\b)[a-z])/g,
        "important")
      .replace(/\b(is|are|was|were|be|been|being|seems|seem|remains|remain|became|becomes) significant\b/g,
        "$1 important")
      .replace(/\b(more|most) significant\b(?= than\b| for\b|$)/g,
        "$1 important")
      /* "play a crucial role in ...ing" is taught as "= ... is very
         important for ..." and "plays a significant/important role"
         already fold together above, but crucial/vital/key/major/
         central/essential role in the same frame graded wrong.
         Only the role frame folds (article included); predicative
         "is crucial/essential" (stronger than important), "key
         factor", "essential bills" and the bare terms stay distinct. */
      .replace(/\ba (?:crucial|vital|key|major|central) (roles?)\b/g,
        "an important $1")
      .replace(/\ban essential (roles?)\b/g, "an important $1")
      .replace(/\b(?:crucial|vital|key|major|central|essential) (roles?)\b/g,
        "important $1")
      /* Predicative essential/vital/necessary/crucial are the same
         必不可少 judgement: "It is essential that every student
         submit the form" (d144) written with vital/necessary, and
         "digital skills become essential" (d164) written vital,
         graded wrong. Only be/become/remain/seem + optional
         not/absolutely before that/to/for or at clause end folds
         onto essential; attributive "essential bills", weaker
         "important", and the bare terms stay distinct. */
      .replace(/\b(is|are|was|were|be|been|being|seems|seem|remains|remain|became|becomes|become) ((?:not )?(?:absolutely |really |truly )?)vital\b(?= that\b| to\b| for\b|$)/g,
        "$1 $2essential")
      .replace(/\b(is|are|was|were|be|been|being|seems|seem|remains|remain|became|becomes|become) ((?:not )?(?:absolutely |really |truly )?)necessary\b(?= that\b| to\b| for\b|$)/g,
        "$1 $2essential")
      .replace(/\b(is|are|was|were|be|been|being|seems|seem|remains|remain|became|becomes|become) ((?:not )?(?:absolutely |really |truly )?)crucial\b(?= that\b| to\b| for\b|$)/g,
        "$1 $2essential")
      /* "be against" (d72) and "oppose" (d111) are taught with the
         identical gloss 反对 in parallel examples ("He is against
         building the road" / "Many residents oppose the new road",
         pattern "others oppose it"), but typing one where the other
         is stored graded wrong. The be-against / be-opposed-to /
         be-opposing forms fold onto the agreeing oppose verb form,
         negatives included ("are not against" = "do not oppose");
         "weigh benefits against risks", the passive "was opposed
         by residents", "against the law/wall" and adjectival
         "opposing views" stay distinct. */
      .replace(/\b(?:am|are) not (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to|opposing(?!(?: views?|teams?|sides?|party|parties|forces|army|camp)\b))\b/g,
        "do not $1oppose")
      .replace(/\bis not (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to|opposing(?!(?: views?|teams?|sides?|party|parties|forces|army|camp)\b))\b/g,
        "does not $1oppose")
      .replace(/\b(?:was|were) not (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to|opposing(?!(?: views?|teams?|sides?|party|parties|forces|army|camp)\b))\b/g,
        "did not $1oppose")
      .replace(/\bis (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to|opposing(?!(?: views?|teams?|sides?|party|parties|forces|army|camp)\b))\b/g,
        "$1opposes")
      .replace(/\b(?:am|are|be) (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to|opposing(?!(?: views?|teams?|sides?|party|parties|forces|army|camp)\b))\b/g,
        "$1oppose")
      .replace(/\b(?:was|were) (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to|opposing(?!(?: views?|teams?|sides?|party|parties|forces|army|camp)\b))\b/g,
        "$1opposed")
      .replace(/\bbeen (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to)\b/g,
        "been $1opposing")
      /* The 's=has fold above already turned "he is (not) opposed
         to ..." into "he has (not) opposed to ..."; fold that back
         onto the present verb form (a genuine "has opposed" never
         takes "to"). */
      .replace(/\bhas not (strongly |firmly |totally |completely )?opposed to\b/g,
        "does not $1oppose")
      .replace(/\bhas (strongly |firmly |totally |completely )?opposed to\b/g,
        "$1opposes")
      .replace(/\b(has|have|had) (strongly |firmly |totally |completely )?opposed\b(?! to\b)/g,
        "$1 been $2opposing")
      .replace(/\bbeing (strongly |firmly |totally |completely )?(?:against(?!(?: the (?:law|rules|wall))\b)|opposed to)\b/g,
        "$1opposing")
      /* "be in favour of" (d72 赞成 "Most people are in favour of
         the plan", d162 支持；赞成 "I am in favour of hybrid
         working") and "support" (d53/d83/d111 支持 "Evidence
         supports this view", pattern "Some people support the
         plan") are the same endorse verb, but typing one where the
         other is stored graded wrong. The be-in-favour-of forms
         fold onto the agreeing support verb form, negatives
         included ("are not in favour of" = "do not support");
         CANON already turned favour into favor. "do me a favour",
         a noun-phrase "a vote in favour of the plan" (no be-verb)
         and bare "favour" stay distinct. The trailing fragment
         "am in favour" (d72 pattern skeleton, no "of") folds too,
         so the skeleton still sits inside its folded answer. */
      .replace(/\b(?:am|are) not (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "do not $1support")
      .replace(/\bis not (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "does not $1support")
      .replace(/\b(?:was|were) not (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "did not $1support")
      .replace(/\bis (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "$1supports")
      .replace(/\b(?:am|are|be) (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "$1support")
      .replace(/\b(?:was|were) (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "$1supported")
      .replace(/\bbeen (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "$1supported")
      .replace(/\bbeing (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "$1supporting")
      /* The 's=has fold above already turned "she is (not) in
         favour of ..." into "she has (not) in favor of ..."; fold
         that back onto the present verb form. */
      .replace(/\bhas not (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "does not $1support")
      .replace(/\bhas (strongly |firmly |totally |completely |really |fully )?in favor(?: of)?\b/g,
        "$1supports")
      .replace(/\be mail\b/g, "email")
      .replace(/\bweb site\b/g, "website")
      .replace(/\bon line\b/g, "online")
      /* British "per cent" (also "per-cent", hyphen already a space)
         is the same word as "percent": stored answers carry "%"
         (45% d109, 60% d109 dictation, 40% d157) and "45 percent"
         passed while "45 per cent" graded wrong. A bare "cent"
         (currency) is untouched. */
      .replace(/\bper cent\b/g, "percent")
      /* Rates: stored answers use the "a" form ("twice a day" d46,
         "450 pounds a month" d148, "eight yuan a kilo" d40, "three
         times a week" d39, "two hours a day" d162) but "twice per
         day" / "450 pounds per month" / "8 yuan per kilo" graded
         wrong, as did the slash form ("£450/month", "¥8/kg" — the
         slash already became a space, leaving "450 pounds month").
         Only a rate context folds (frequency/currency/duration word
         before the period), so a bare "waiting a day" or "took her
         a month" stays distinct from "per". */
      /* Rate "once a week/month" is "one time a week/month" (and
         the slash form "once/month"); fold before the rate rule,
         whose word list gains singular "time" for the spelled-out
         form. Bare "once" (formerly) never reaches this. */
      .replace(/\bonce (?:a|per) (day|week|month|year|hour)\b/g,
        "1 time per $1")
      .replace(/\bonce (day|week|month|year|hour)\b/g,
        "1 time per $1")
      .replace(/\b(times|time|twice|once|pounds|dollars|euros|yuan|hours|hour|minutes|minute) (?:a|per) (day|week|month|year|hour|kilo)\b/g,
        "$1 per $2")
      .replace(/\b(times|time|twice|once|pounds|dollars|euros|yuan|hours|hour|minutes|minute) (day|week|month|year|hour|kilo)\b/g,
        "$1 per $2")
      /* Clock readings: stored answers use the British form
         ("half past ten" d10 dictation, "half past six" d10
         back-translation, "half past nine" d17 dictation) but the
         digital reading ("ten thirty", "10:30" — the colon already
         became a space) graded wrong. Fold half/quarter past/to
         and the H fifteen/thirty/forty-five readings to "H MM";
         "eleven o'clock" is also just "eleven". Only real clock
         hours 1-12 fold, and a bare "half"/"quarter"/"o'clock"
         (not a clock) is untouched. This runs before
         numbersToDigits so "ten thirty" is not read as year 1030. */
      .replace(/\b(?:a )?quarter (past|to) (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\b/g,
        function (m, dir, hour) {
          var h = NUM_SMALL[hour] != null ? NUM_SMALL[hour] : Number(hour);
          if (!(h >= 1 && h <= 12)) return m;
          return dir === "past" ? h + " 15"
            : (h === 1 ? 12 : h - 1) + " 45";
        })
      .replace(/\bhalf past (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\b/g,
        function (m, hour) {
          var h = NUM_SMALL[hour] != null ? NUM_SMALL[hour] : Number(hour);
          return h >= 1 && h <= 12 ? h + " 30" : m;
        })
      .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2}) (fifteen|thirty|forty five)\b/g,
        function (m, hour, minute) {
          var h = NUM_SMALL[hour] != null ? NUM_SMALL[hour] : Number(hour);
          if (!(h >= 1 && h <= 12)) return m;
          return h + " " + { fifteen: 15, thirty: 30,
            "forty five": 45 }[minute];
        })
      .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2}) o'clock\b/g,
        function (m, hour) {
          var h = NUM_SMALL[hour] != null ? NUM_SMALL[hour] : Number(hour);
          return h >= 1 && h <= 12 ? String(h) : m;
        })
      /* Fraction articles align with the digit fractions above:
         stored "a third" (CANON already made it "a 3rd") is the
         "one third" a typed 1/3 folds to. Runs after the clock
         folds, so "a quarter past nine" / "a half past" already
         became a time and never reach here as fractions. */
      .replace(/\ba 3rd\b/g, "1 3rd")
      .replace(/\b(?:a|one) half\b/g, "half")
      .replace(/\b(?:a|one) quarter\b/g, "quarter")
      /* The glued letter-digit split above turned "1st" into "1 st";
         rejoin digit ordinals (any suffix rejoins, so "1th" still
         differs from "1st"), and fold compound ordinals left as
         "twenty 1st" by the CANON map into "21st". */
      .replace(/\b(\d+) (st|nd|rd|th)\b/g, "$1$2")
      .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) ([1-9])(st|nd|rd|th)\b/g,
        function (m, tens, unit, suffix) {
          return String(NUM_TENS[tens] + Number(unit)) + suffix;
        })
      /* A day-of-month next to a month name is the same date with or
         without its ordinal suffix, in either order: the day173
         dictation stores "7 April, not 1 April", but "7th April",
         "the seventh of April" (CANON already folded the word) and
         American "April 7" all graded wrong. Only a correct suffix
         for a real day 1-31 folds ("7st April" stays wrong), and
         month-year ("June 2020") is never reordered. */
      .replace(/\b(?:the )?(\d{1,2})(st|nd|rd|th) (?:of )?(january|february|march|april|may|june|july|august|september|october|november|december)\b/g,
        function (m, day, suffix, month) {
          return ordinalSuffix(Number(day)) === suffix && Number(day) >= 1
            ? day + " " + month : m;
        })
      .replace(/\b(january|february|march|april|may|june|july|august|september|october|november|december) (\d{1,2})(st|nd|rd|th)?\b/g,
        function (m, month, day, suffix) {
          var n = Number(day);
          return n >= 1 && n <= 31 && (!suffix || ordinalSuffix(n) === suffix)
            ? day + " " + month : m;
        })
      /* "help" (d22 帮助, "Can you help me, please?") and "support"
         (d83 支持；帮助, "Friends support each other in hard times")
         share the gloss 帮助 for helping people, but typing one
         where the other is stored graded wrong. Only the help-people
         use folds, tense agreeing: support forms before a person
         object (pronoun, each other, people/others/everyone), the
         noun after for/a possessive ("ask for support", "thank you
         for your support"), and the bare term. The endorse sense
         ("Evidence supports this view", "supports my dreams",
         "support the plan") cannot take "help", so it stays
         distinct; "her" only folds clause-final or before
         please/with/and/to so "supports her dreams" never folds. */
      .replace(/\b(support|supports|supported|supporting)\b(?= (?:me|you|him|us|them|each other|people|others|everyone|someone|anyone)\b| her(?:$| (?:please|with|and|to|in|at)\b))/g,
        function (m, verb) {
          var map = { support: "help", supports: "helps",
                      supported: "helped", supporting: "helping" };
          return map[verb];
        })
      .replace(/\b(for|your|my|his|her|their|our) support\b/g, "$1 help")
      .replace(/^support$/, "help")
      /* "punish" (d81 惩罚, "The law can punish people who break
         it") and "penalise" (d163 惩罚；使受不利, "Policy should
         not penalise low-income commuters") are the same verb in
         the same slot, but swapping them graded wrong. Every
         inflected form folds tense-agreeing (CANON already turned
         penalise/penalised into the -ize spelling, so both
         spellings are listed); the nouns "punishment"/"penalty"
         are different words and never fold. */
      .replace(/\b(penalise|penalize|penalises|penalizes|penalised|penalized|penalising|penalizing)\b/g,
        function (m, verb) {
          var map = { penalise: "punish", penalize: "punish",
                      penalises: "punishes", penalizes: "punishes",
                      penalised: "punished", penalized: "punished",
                      penalising: "punishing", penalizing: "punishing" };
          return map[verb];
        })
      /* "article" (d51/d80 文章, "The article is about new schools
         in the city" / "I read an article about space travel"),
         "text" (d95 文章；文本, "This text is about saving water")
         and "passage" (d152 文章；段落, "Read the passage before
         judging the statements") are the same noun in the same
         slot, but swapping them graded wrong. Only the noun folds:
         "text" the verb (d58 发短信, "Text me when you arrive",
         "She texts me") has no determiner before it and stays
         distinct, as do the grammar term "definite/indefinite
         article", "text message" and "passage of time" (glued
         into one token first). "a text/passage" becomes "an article"
         so the article choice agrees; a bare "a article" stays
         wrong. */
      .replace(/\b(definite|indefinite) (article|passage|text)\b/g, "$1$2")
      .replace(/\btext messages?\b/g, "textmessage")
      .replace(/\bpassage of time\b/g, "passageoftime")
      .replace(/\ba (?:text|passage)\b/g, "an article")
      .replace(/\bpassages\b/g, "articles")
      .replace(/\bpassage\b/g, "article")
      .replace(/\b(the|a|this|that|these|those|my|your|his|her|their|our|each|every|any|no|both|all|same|following|whole) ((?:[a-z]+|\d+(?:st|nd|rd|th)) )?(texts?)\b/g,
        function (m, det, adj, noun) {
          return det + " " + (adj || "") +
            (noun === "texts" ? "articles" : "article");
        })
      .replace(/^texts$/, "articles")
      .replace(/^text$/, "article")
      /* "chart" (d115 图表, "The chart shows changes over ten
         years") and "diagram" (d160 图表；示意图, "The diagram
         illustrates how paper is recycled") are the same noun in
         the same slot, but swapping them graded wrong. Only the
         plain noun folds: typed chart kinds keep their names
         ("bar chart" d157 / "pie chart" / "process diagram" are
         glued first, so "bar diagram" never matches), and verb
         use stays distinct ("diagram the data" is not the verb
         "chart the data" — a determiner/pronoun object right
         after diagram blocks the fold). */
      .replace(/\b(bar|pie|line|flow|column|process) (charts?|diagrams?)\b/g, "$1$2")
      .replace(/\b(diagrams?)\b( ([a-z]+))?/g,
        function (m, noun, tail, next) {
          if (next && /^(the|a|an|this|that|these|those|it|them|him|her|us|me|you|my|your|his|their|our)$/.test(next))
            return m;
          return (noun === "diagrams" ? "charts" : "chart") + (tail || "");
        })
      /* "often" (d24/d39 经常, "He often visits his grandma") and
         "regularly" (d69 定期地；经常, "She exercises regularly"
         她经常锻炼） are the same frequency adverb in a clause, but
         swapping them graded wrong. Only the in-clause adverb
         folds (initial/medial/final, "more regularly" included);
         the bare terms, the fixed question "how often", and
         "regularly scheduled/spaced" （定期安排/等距） stay
         distinct. */
      .replace(/^regularly(?= [a-z])(?! (?:scheduled|spaced)\b)/, "often")
      .replace(/\b([a-z]+) regularly(?= ([a-z]+))/g,
        function (m, prev, next) {
          if (prev === "how" || /^(scheduled|spaced)$/.test(next))
            return m;
          return prev + " often";
        })
      .replace(/\b([a-z]+) regularly$/g,
        function (m, prev) {
          return prev === "how" ? m : prev + " often";
        })
      /* Object relative pronoun: that / which / who(m) or nothing
         ("The novel which I read last week was great", "This is the
         book which I bought yesterday", "The cake that she made was
         delicious", stored omitted "a skill I learned recently" /
         "the way we work" / "items they had not planned to buy"),
         but swapping or dropping it graded wrong. Canon folds the
         explicit which/who/whom to that and inserts that in the
         omitted form, only in the object frame (antecedent +
         pronoun subject + verb). Subject relatives ("the people who
         live here", "the book that is on the table"), complement
         that ("she said that she was tired" — "said which she"
         never folds), temporal adjuncts ("this week I will...",
         "last night I slept", "in the evening we sit"), embedded
         questions ("how brave she is") and verb + object "you"
         ("helps you improve", "thank you for...") stay distinct.
         "who" only folds after a person antecedent and "which"
         never after one, so "the book who I bought" and "the
         person which they know" stay wrong. */
      .replace(/\b([a-z]+) (which|who|whom) (i|you|he|she|we|they) ([a-z]+)\b/g,
        function (m, ant, rel, subj, verb) {
          var person = /^(person|people|man|woman|men|women|teacher|student|students|friend|friends|doctor|nurse|writer|author|singer|actor|actress|boy|girl|child|children|mother|father|sister|brother|neighbour|neighbor|visitor|guest|customer|client|worker|driver|farmer|engineer|scientist|artist|player|leader|manager|officer|king|queen|lady|gentleman|guy|kid|baby|adult|human|resident|citizen|member|partner|husband|wife|son|daughter|parent|parents|grandfather|grandmother|grandma|grandpa|uncle|aunt|cousin|classmate|colleague|boss|employee|employer|owner|seller|buyer|reader|listener|speaker|learner|beginner|candidate|applicant|volunteer|stranger|someone|somebody|anyone|anybody|everyone|everybody|nobody|one)$/.test(ant);
          if (/^(if|when|while|before|after|because|although|though|since|until|unless|so|but|and|or|then|now|here|there|what|how|why|where|that|this|it|is|are|was|were|be|been|have|has|had|do|does|did|can|could|will|would|should|shall|may|might|must|not|no|know|knows|knew|ask|asks|asked|wonder|wonders|wondered|see|sees|saw|tell|tells|told|say|says|said|think|thinks|thought)$/.test(ant))
            return m;
          if ((rel === "who" || rel === "whom") && !person) return m;
          if (rel === "which" && person) return m;
          return ant + " that " + subj + " " + verb;
        })
      .replace(/\b([a-z]+) (i|you|he|she|we|they) ([a-z]+)\b/g,
        function (m, ant, subj, verb, offset, whole) {
          var before = whole.slice(0, offset).trim().split(" ");
          var prev = before[before.length - 1] || "";
          var prev2 = before[before.length - 2] || "";
          if (/^(if|when|while|before|after|because|although|though|since|until|unless|lest|so|but|and|or|then|now|here|there|what|how|why|where|who|which|that|this|it|is|are|was|were|be|been|have|has|had|do|does|did|can|could|will|would|should|shall|may|might|must|not|no|yes|thank|thanks|please|sorry|welcome|hello|goodbye|today|yesterday|tomorrow|tonight|sometimes|often|always|usually|never|really|just|also|only|even|still|already|yet|first|second|third|finally|however|therefore|moreover|furthermore|besides|instead|meanwhile|otherwise|consequently|hence|thus|indeed|actually|probably|possibly|perhaps|maybe|certainly|more|less|fewer|better|worse|said|say|says|think|thinks|thought|know|knows|knew|hope|hopes|hoped|believe|believes|believed|argue|argues|argued|claim|claims|claimed|admit|admits|admitted|suggest|suggests|suggested|tell|tells|told|warn|warns|warned|promise|promises|promised|reply|replies|replied|agree|agrees|agreed|feel|feels|felt|note|notes|noted|report|reports|reported|assume|assumes|assumed|suppose|supposes|supposed|expect|expects|expected|understand|understands|understood|remember|remembers|remembered|maintain|maintains|maintained|insist|insists|insisted|propose|proposes|proposed|announce|announces|announced|check|checks|checked|predict|predicts|predicted|help|helps|helped|give|gives|gave|show|shows|showed|teach|teaches|taught|wish|wishes|wished|meet|meets|met|see|sees|saw|call|calls|called|let|lets|make|makes|made|ask|asks|asked|send|sends|sent|bring|brings|brought|offer|offers|offered|remind|reminds|reminded|inform|informs|informed|invite|invites|invited|allow|allows|allowed|encourage|encourages|encouraged|want|wants|wanted|need|needs|needed|like|likes|liked|love|loves|loved|hear|hears|heard|watch|watches|watched|follow|follows|followed|visit|visits|visited|join|joins|joined|support|supports|supported)$/.test(ant))
            return m;
          if (/ly$/.test(ant) && ant.length > 4) return m;
          if (/^(how|what|why|when|where|before|after|while|if)$/.test(prev))
            return m;
          if (/^(too|for|good|well|all|both|each|very|so|not|now|then|here|there|today|yesterday|tomorrow|alone|together|back|home|away|out|up|down|off|on|in|at|to|of|with|and|or|but|if|when|because)$/.test(verb))
            return m;
          /* Temporal adjunct, not a relative clause: "this week I
             will", "last night I slept", "every Saturday I take",
             "in the evening we sit", "in a year you will". "the day
             I arrived" (prev the, no in/on) still folds. */
          if (/^(week|month|year|day|morning|afternoon|evening|night|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|winter)$/.test(ant) &&
              (/^(this|last|next|every|each|one|a|an|on|in|during)$/.test(prev) ||
               (/^the$/.test(prev) && /^(in|on|during|before|after)$/.test(prev2))))
            return m;
          if (subj === "you" &&
              !/^(can|could|will|would|should|must|may|might|have|has|had|are|is|was|were|do|does|did)$/.test(verb) &&
              !/^(the|a|an|this|that|these|those|my|your|his|her|its|our|their|each|every|any|no|all|some|many|most|few|several|both|either|neither|another|other|same|first|second|third|last|next|only)$/.test(prev) &&
              !/est$/.test(prev) && !/s$/.test(ant) && prev !== "")
            return m;
          return ant + " that " + subj + " " + verb;
        })
      /* "must" (d36 必须 "We must be quiet in the library") and
         "have to" (same lesson 不得不；必须 "I have to get up
         early for work", pattern "I have to work on Sunday",
         he/she "has to") are the same present obligation before a
         verb, but swapping them in a sentence graded wrong. Only
         that frame folds: the bare terms stay distinct (d36
         contrasts them), "must not" （禁止） never meets "do not
         have to" （不必） because a preceding do/does/did/not/
         never/modal blocks the fold, "will have to" keeps its
         future form, and "have to do with" （与…有关） is not
         obligation at all. */
      .replace(/\b(have|has) to (?!(?:do with)\b)([a-z]+)/g,
        function (m, aux, verb, offset, whole) {
          var before = whole.slice(0, offset);
          if (/(?:^| )(?:do|does|did|not|never|will|would|shall|should|can|could|may|might|must|to) $/.test(before))
            return m;
          return "must " + verb;
        })
      /* "take part in" (d97 参加, "Many students take part in the
         race") and "participate in" are the same verb frame, but
         swapping them graded wrong in every tense. Only the
         in-frame (or clause-final "can take part") folds, tense
         preserved; "take part of ..." (take some of it) and the
         noun "part" alone stay distinct. */
      .replace(/\b(take|takes|took|taking|taken) part(?= in(?: [a-z]|$)|$)/g,
        function (m, verb) {
          return { take: "participate", takes: "participates",
            took: "participated", taking: "participating",
            taken: "participated" }[verb];
        })
      /* "meanwhile" (d71 与此同时, "Mum cooked. Meanwhile, Dad set
         the table", d164 "Companies, meanwhile, can cut office
         costs") and clause-initial / parenthetical "at the same
         time" are the same adverbial connector, but swapping them
         graded wrong. Only the frame with a following clause
         folds; clause-final simultaneity ("arrived at the same
         time", d130 "hold more than one identity at the same
         time"), "at the same time as/of ..." and the bare terms
         stay distinct. */
      .replace(/\bat the same time(?= [a-z])(?! (?:as|of|and|but|or|today|tomorrow|yesterday|next|last)\b)/g,
        "meanwhile")
      /* "check" (d51 核实；检查, "Always check the news before you
         share it", "Check your answer at the end") and "review"
         (d178 检查；回顾, "Review flagged questions in the final
         minutes", "Teachers should review borderline cases") are
         the same look-over verb before an object, but typing one
         where the other is stored graded wrong in every tense.
         Only verb + object folds onto "check" (determiner /
         possessive / pronoun object, or a study-material noun
         phrase), plus the passive; the noun "review" (peer
         review, light review, final review session), "review at
         increasing intervals", "review for verb forms" and the
         bare terms stay distinct, and "check in/out" is never
         touched. */
      .replace(/\b(reviewing|reviews|reviewed|review) (?=(?:the|a|an|this|that|these|those|each|every|all|any|some|my|your|his|her|its|our|their|it|them|what|who)\b|(?:[a-z]+ )?(?:questions?|answers?|notes?|words?|cases?|chunks?|topics?|plans?|facts?|sources?|websites?|messages?|details?|errors?|mistakes?|results?|data|work|log|news|spelling|grammar|vocabulary)\b)/g,
        function (m, form, offset, whole) {
          var prev = (whole.slice(0, offset).trim().split(" ").pop() || "");
          if (/^(a|an|the|this|that|peer|light|final|plan|security)$/.test(prev))
            return m;
          return { reviewing: "checking ", reviews: "checks ",
                   reviewed: "checked ", review: "check " }[form];
        })
      .replace(/\b(be|is|are|was|were|been|being) reviewed\b/g,
        "$1 checked")
      .split(" ");
    return numbersToDigits(words).join(" ");
  }
  function sameAnswer(a, b) {
    var x = canon(a);
    return !!x && x === canon(b);
  }
  /* Review prompts that give only the Chinese meaning have no context
     to pick between synonyms: 63 glosses are shared by 2+ vocab terms
     (therefore/consequently/hence for 因此). Every term sharing the
     gloss (parenthetical notes stripped) is a correct answer — UNLESS
     the parenthetical is the distinguishing marker itself: the prompt
     「是（过去，单数）」 accepting "were", 「许多（可数）」 accepting
     "much", 「一些（肯定句）」 accepting "any" or 「跑步」 accepting
     the gerund "running" teaches the exact contrast the note exists
     to teach. When either side's note carries such a marker (number,
     countability, polarity, part of speech, mood), only an exact
     full-meaning match counts. */
  var CONTRAST_NOTE = /单数|复数|可数|不可数|肯定句|疑问|否定|动名词|名词|动\/名|虚拟语气|匹配题|Little did/;
  function synonymAccepts(vocab, meaning, term) {
    var strip = function (m) {
      return String(m || "").replace(/[（(][^）)]*[）)]/g, "").trim();
    };
    var notes = function (m) {
      return (String(m || "").match(/[（(][^）)]*[）)]/g) || []).join("");
    };
    var gloss = strip(meaning);
    if (!gloss) return [];
    var promptContrast = CONTRAST_NOTE.test(notes(meaning));
    var seen = Object.create(null), out = [];
    (vocab || []).forEach(function (w) {
      if (!w || strip(w.meaning) !== gloss) return;
      if ((promptContrast || CONTRAST_NOTE.test(notes(w.meaning))) &&
          String(w.meaning || "").trim() !== String(meaning || "").trim())
        return;
      var t = String(w.term || "");
      if (!t || normalize(t) === normalize(term) || seen[normalize(t)]) return;
      seen[normalize(t)] = 1; out.push(t);
    });
    return out;
  }
  /* Two Chinese glosses overlap when they share a component once
     parenthetical notes are stripped (like=喜欢 vs enjoy=享受；喜欢,
     therefore=因此 vs as a result=结果；因此). A meaning-choice
     question offering both has two right answers, so such a word must
     never be a distractor for the other — in vocab quiz/retest the
     options are the meanings themselves, in game recall the prompt is
     the meaning and the options are terms. Contrast pairs whose note
     is the distinction (was/were both 是） also count as overlapping:
     losing them as distractors is harmless, grading a right meaning
     wrong is not. */
  function meaningOverlap(a, b) {
    var parts = function (m) {
      return String(m || "").replace(/[（(][^）)]*[）)]/g, "")
        .split(/[；;、/]/).map(function (x) { return x.trim(); })
        .filter(Boolean);
    };
    var pb = parts(b);
    return parts(a).some(function (x) { return pb.indexOf(x) >= 0; });
  }
  function gradeAnswer(question, input) {
    var got = canon(input);
    if (!got) return false;
    var accepted = [question.answer].concat(question.accept || []);
    return accepted.some(function (a) { return canon(a) === got; });
  }
  /* A clock fragment in a skeleton ("it is half past", day10) has no
     hour of its own, so canon leaves it unfolded while a finished
     sentence folds to "it is 6 30" — the skeleton then never matched
     its own standard answer, and writing the digital reading in the
     substitution step failed the same way. The fragment matches
     either its literal words or a folded hour+minute pair. */
  function clockFragmentMinute(skel) {
    for (var i = 0; i + 1 < skel.length; i++) {
      if (skel[i] === "half" && skel[i + 1] === "past") return "30";
      if (skel[i] === "quarter" && skel[i + 1] === "past") return "15";
      if (skel[i] === "quarter" && skel[i + 1] === "to") return "45";
    }
    return null;
  }
  function skeletonOk(sentence, skeleton) {
    var words = canon(sentence).split(" ");
    skeleton = canon((skeleton || []).join(" ")).split(" ").filter(Boolean);
    var i = 0;
    for (var k = 0; k < words.length && i < skeleton.length; k++) {
      if ((skeleton[i] === "half" || skeleton[i] === "quarter") &&
          (skeleton[i + 1] === "past" || skeleton[i + 1] === "to") &&
          /^\d{1,2}$/.test(words[k]) &&
          words[k + 1] === clockFragmentMinute(skeleton.slice(i, i + 2))) {
        i += 2; k++; /* folded "6 30" covers "half past" */
      } else if (skeleton[i] === "whereas" && words[k] === "while") {
        i++; /* bare skeleton whereas; in a sentence it folds to while */
      } else if (skeleton[i] === "majority" && words[k] === "most") {
        i++; /* bare skeleton majority (d115); in a sentence
                "the majority of ..." folds to "most ..." */
      } else if (skeleton[i] === "a" &&
          skeleton[i + 1] === "number" && skeleton[i + 2] === "of" &&
          words[k] === "many") {
        i += 3; /* skeleton "a number of" (d134); in a sentence
                   it folds to "many ..." */
      } else if (skeleton[i] === "instead" && skeleton[i + 1] === "of" &&
          words[k] === "rather" && words[k + 1] === "than") {
        i += 2; k++; /* bare skeleton "instead of" (d123); before a
                gerund in a sentence it folds to "rather than" */
      } else if (/^(which|who|whom)$/.test(skeleton[i]) && words[k] === "that") {
        i++; /* skeleton "the book which" is a fragment; in a full
                sentence the object relative folds to that (or is
                dropped, which canon re-inserts as that) */
      } else if (words[k] === skeleton[i]) i++;
    }
    return i === skeleton.length;
  }
  /* Grading a produced sentence needs more than the skeleton itself:
     "My name is" / "I am" / "Consequently" alone passed the pattern
     substitution, the post-reveal back-translation and the grammar
     review as a finished sentence, so a fragment counted as recall
     and rescheduled the item weeks out. Require at least one word
     beyond the skeleton (contractions canonicalize on both sides,
     so "I'm" is still just the skeleton and "I'm happy" passes).
     skeletonOk stays for content checks, where some standard answers
     legitimately equal their skeleton. */
  function skeletonSentenceOk(sentence, skeleton) {
    var words = canon(sentence).split(" ").filter(Boolean);
    var skel = canon((skeleton || []).join(" ")).split(" ").filter(Boolean);
    /* A folded clock ("it is 6 30", 4 tokens) is one token shorter
       than its unfolded skeleton ("it is half past", 4) plus the
       hour the learner supplied, so the fragment counts one less
       when the sentence really carries the folded time; a bare
       "it is half past" has no folded pair and stays a fragment. */
    var minute = clockFragmentMinute(skel), effective = skel.length;
    /* Skeleton "a number of" (3 tokens) folds to "many" (1) in a
       finished sentence, so it counts two less there; a bare
       "a number of contribute to" has no "many" and stays a
       fragment. */
    for (var j = 0; j + 2 < skel.length; j++) {
      if (skel[j] === "a" && skel[j + 1] === "number" &&
          skel[j + 2] === "of" && words.indexOf("many") >= 0) {
        effective -= 2; break;
      }
    }
    if (minute) {
      for (var k = 0; k + 1 < words.length; k++) {
        if (/^\d{1,2}$/.test(words[k]) && words[k + 1] === minute) {
          effective--; break;
        }
      }
    }
    return words.length > effective && skeletonOk(sentence, skeleton);
  }
  /* Pattern substitution hints often tell the learner to change a
     skeleton word itself ("换主语和衣服：He is wearing a black
     jacket." for skeleton she/is/wearing/a, "换部位：My head hurts.",
     or to answer the question: "回答：Yes, I am fine."), so copying
     the model sentence printed in the hint was marked wrong in
     120 hint examples across 156 of 527 patterns. The hint's own
     example sentences count as correct substitution; everything else
     still needs the whole skeleton completed. Examples are the
     capitalised English runs in the hint (split on Chinese text and
     " / " alternatives); fragments with "...", pronoun lists with
     "/" (I/you/we/they) and bare two-word mentions without sentence
     punctuation ("用 I am 造一句") are not examples. */
  function hintExamples(hint) {
    var out = [];
    String(hint || "").split(/[\u4e00-\u9fff，。；：、（）【】《》“”]+/)
      .forEach(function (raw) {
        raw.split(/\s+\/\s+/).forEach(function (part) {
          var s = part.trim().replace(/^[^A-Za-z]+/, "").trim();
          if (!s || s.indexOf("...") >= 0 || s.indexOf("…") >= 0 ||
              s.indexOf("/") >= 0 || !/^[A-Z]/.test(s)) return;
          var words = s.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
          if (words.length < 2) return;
          if (words.length === 2 && !/[.?!]$/.test(s)) return;
          out.push(s.replace(/[.?!]+$/, ""));
        });
      });
    return out;
  }
  function patternSubOk(sentence, pattern) {
    pattern = pattern || {};
    if (skeletonSentenceOk(sentence, pattern.skeleton)) return true;
    return hintExamples(pattern.substitutionHint).some(function (ex) {
      return sameAnswer(ex, sentence);
    });
  }

  /* What counts as a correct closed-book answer for a ledger entry.
     Pronunciation terms look like "/iː/ see · sheep" (example is empty):
     any example word after the symbol counts. Grammar terms may list
     alternatives "I am ... / You are ...": the skeleton is the first
     alternative's words, never the "/" separator itself. */
  function reviewAnswerFor(entry) {
    entry = entry || {};
    var term = String(entry.term || "");
    if (entry.kind === "pronunciation") {
      var rest = term.replace(/^\/[^/]*\/\s*/, "");
      var words = rest.split("·").map(function (w) {
        var m = w.trim().match(/^[A-Za-z][A-Za-z' -]*/);
        return m ? m[0].trim() : "";
      }).filter(Boolean);
      if (!words.length && entry.example) words = [String(entry.example).trim()];
      return { answer: words[0] || term, accept: words.slice(1), skeletonWords: null };
    }
    if (entry.kind === "grammar") {
      var first = term.split("/")[0].replace(/\.\.\./g, " ");
      var skel = normalize(first).split(" ").filter(Boolean).slice(0, 3);
      return { answer: term, accept: [], skeletonWords: skel.length ? skel : null };
    }
    return { answer: term, accept: [], skeletonWords: null };
  }
  /* Sound-symbol queue (1.2.21): symbols are learned one card at a time,
     only ~3 a day, in lesson order across days — Day1's 12 vowels take
     four days, then Day2's 8, then Day3's 12, queueing onward instead of
     one overwhelming 12-symbol step. phonemeOffset in state is how many
     queue symbols are already learned; each lesson's 学发音 step takes the
     next batch from the queue, whatever lesson the symbols came from. */
  var PHONEME_PER_DAY = 3;
  function phonemeQueue(lessons) {
    var out = [];
    (lessons || []).forEach(function (l) {
      (l.phonemes || []).forEach(function (p) {
        var item = {}; for (var k in p) item[k] = p[k];
        item.sourceDay = l.day; out.push(item);
      });
    });
    return out;
  }
  function phonemeBatch(lessons, offset, perDay) {
    var queue = phonemeQueue(lessons);
    var start = Math.min(queue.length,
      Math.max(0, Math.floor(Number(offset)) || 0));
    var items = queue.slice(start, start + (perDay || PHONEME_PER_DAY));
    return { items: items, offset: start, total: queue.length,
      remaining: queue.length - start - items.length };
  }
  /* Old states have no phonemeOffset: infer it so nobody repeats or loses
     symbols. A finished old-style 学发音 step counts that lesson's whole
     symbol list (boss finished Day1's 12 -> offset 12, Day2 starts on the
     next symbols); a breakpoint past 学发音 counts it too; a breakpoint
     inside the old step lands in the 3-symbol batch it was in. Imported
     imported-backup states (lessonsProgress + resume / prog.resume) follow
     the same rules. */
  function inferPhonemeOffset(state, lessons) {
    state = state || {}; lessons = lessons || [];
    var total = phonemeQueue(lessons).length;
    /* ""/false/[] are not 0 and true is not 1 (Number() coerces them):
       a junk offset must fall through to inference, not reset the queue. */
    var pho = typeof state.phonemeOffset === "number" ? state.phonemeOffset
      : (typeof state.phonemeOffset === "string" &&
         state.phonemeOffset.trim() !== "" ? Number(state.phonemeOffset) : NaN);
    if (isFinite(pho))
      return Math.min(total, Math.max(0, Math.floor(pho)));
    var prog = state.lessonsProgress || {}, offset = 0, before = {};
    var cum = 0;
    lessons.forEach(function (l) {
      before[l.day] = cum;
      var done = (prog[l.day] && prog[l.day].doneSteps) || [];
      if (done.indexOf("phoneme") >= 0) offset = cum + (l.phonemes || []).length;
      var pr = prog[l.day] && prog[l.day].resume;
      if (pr && pr.step && pr.step !== "review" && pr.step !== "phoneme")
        offset = Math.max(offset, cum + (l.phonemes || []).length);
      cum += (l.phonemes || []).length;
    });
    [state.resume, state.resume && state.resume.returnResume].forEach(function (r) {
      if (!r || before[r.day] == null) return;
      var lesson = lessons.find(function (l) { return l.day === r.day; });
      var len = lesson ? (lesson.phonemes || []).length : 0;
      if (r.stepIdx > 1) offset = Math.max(offset, before[r.day] + len);
      else if (r.stepIdx === 1 && r.sub && isFinite(Number(r.sub.idx)))
        offset = Math.max(offset, before[r.day] +
          Math.floor(Math.max(0, Number(r.sub.idx)) / PHONEME_PER_DAY) * PHONEME_PER_DAY);
    });
    return Math.min(total, offset);
  }
  /* 15-second recall game deadline: a timer that fires on time means the
     player really ran out of time, but a timer that fires seconds late
     was suspended by the phone (app backgrounded, call came in, screen
     locked) — grading that as a wrong answer punishes an interruption,
     so the round restarts instead. */
  function recallDeadlineState(deadline, now) {
    var d = Number(deadline), n = Number(now);
    if (!isFinite(d) || !d || !isFinite(n) || n < d) return "waiting";
    return n - d <= 2500 ? "timeout" : "restart";
  }
  function capForTier() { return REVIEW_CAP; }
  function quizCountForTier() { return QUIZ_COUNT; }
  /* Backlog shrinks new words: each 10 overdue items cuts ~1/3, floor 3 (space Day3 backlog preview). */
  function vocabCountFor(lesson, backlog) {
    var base = (lesson.vocabTierCounts && lesson.vocabTierCounts["60"]) || 11;
    base = Math.min(base, lesson.vocab.length);
    if (!backlog || backlog <= 0) return base;
    var cut = Math.floor(backlog / 10);
    return Math.max(Math.min(3, base), base - cut * Math.ceil(base / 3));
  }
  /* Time estimate with the missed-day buffer: focused minutes plus
     30-50% for distraction/rest, splittable across the day. Quoting
     focused time alone (75 min as "大概一小时") set the learner up to
     feel behind. Junk/missing focused values hide the estimate. */
  function estimateMinutes(focused) {
    var f = (typeof focused === "number" || typeof focused === "string")
      ? Number(focused) : NaN;
    if (!isFinite(f) || f <= 0) return null;
    f = Math.round(f);
    return { focused: f, low: Math.ceil(f * 1.3), high: Math.ceil(f * 1.5) };
  }
  /* Plan one lesson's words: carried-over words first, then this lesson's,
     capped at count; everything past the cap stays queued for next time.
     Deduped with a null-prototype map (a plain {} dropped valid
     words named "constructor"/"toString" as if already seen), and the returned carry is ALWAYS the new queue (possibly
     empty) so learned carry words never repeat in later lessons.
     Entries may be { term, day } objects: identity is term + source
     lesson, not the spelling alone. Under a review backlog the carry
     queue lags many lessons, so it can still hold left=左边 (day16)
     when day32 teaches left=离开了 — deduping by spelling swallowed
     the new sense entirely (never taught, never queued, yet that
     lesson's quiz could test it). Same term + same day still dedupes. */
  function planVocab(lessonTerms, carryTerms, count) {
    var cap = Math.max(0, Math.floor(count) || 0);
    var seen = Object.create(null), queue = [];
    (carryTerms || []).concat(lessonTerms || []).forEach(function (e) {
      var t = String((e && typeof e === "object" ? e.term : e) || "");
      if (!t) return;
      var key = t + "\0" + (e && typeof e === "object" ? (e.day || 0) : "");
      if (!seen[key]) { seen[key] = 1; queue.push(e && typeof e === "object" ? e : t); }
    });
    return { words: queue.slice(0, cap), carry: queue.slice(cap) };
  }
  /* Due review queue: wrong + weak first, then oldest ledger; capped, rest deferred. */
  function buildReviewQueue(items) {
    var sorted = items.slice().sort(function (a, b) {
      var rank = { wrong: 0, weak: 1, ledger: 2 };
      if (rank[a.kind] !== rank[b.kind]) return rank[a.kind] - rank[b.kind];
      return String(a.nextDate).localeCompare(String(b.nextDate));
    });
    var cap = REVIEW_CAP;
    return { queue: sorted.slice(0, cap), deferred: sorted.slice(cap) };
  }
  function compareVersion(a, b) {
    var pa = String(a).split(/[-.]/), pb = String(b).split(/[-.]/);
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var x = pa[i] || "0", y = pb[i] || "0";
      var nx = /^\d+$/.test(x) ? +x : x, ny = /^\d+$/.test(y) ? +y : y;
      if (nx < ny) return -1;
      if (nx > ny) return 1;
    }
    return 0;
  }
  function isNewer(remote, local) {
    if (!remote) return false;
    if (!local) return true;
    return compareVersion(remote.contentVersion, local.contentVersion) > 0 ||
           compareVersion(remote.appVersion, local.appVersion) > 0;
  }
  function shuffle(arr, rnd) {
    var a = arr.slice(); rnd = rnd || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  /* Whole-word/phrase term match: substring matching made short due words
     ("hi", "ten", "one") mask unrelated lines ("this", "thirteen",
     "listen", "money") all over resources/logs and bedtime listening,
     while a phrase split by punctuation ("Good morning. ...") must still
     count. Token-sequence match handles both, and avoids regex lookbehind
     (unsupported on older iOS Safari). */
  function termTokens(s) {
    return foldWidth(s).toLowerCase().replace(/[’‘]/g, "'")
      .match(/[a-z]+(?:'[a-z]+)?/g) || [];
  }
  /* Inflected forms give a due term away just as surely as the base
     form: 214 stored examples use only an inflection of their term
     (eye/eyes, get up/gets up, look for/looking for, cry/cries,
     spend/spent), and exact-token matching let those lines through
     bedtime listening and inline masking before the closed-book
     test. Match when two tokens share a plausible base form
     (regular -s/-es/-ies, -ed/-d, -ing with e-drop/undoubling,
     plus common irregulars). Guards keep short words exact: "hi"
     still does not match "his"/"this", "ten" not "tens" is fine to
     mask but "one" never matches "money". */
  var IRREGULAR_BASE = {
    children: "child", men: "man", women: "woman", feet: "foot",
    teeth: "tooth", mice: "mouse", geese: "goose",
    went: "go", gone: "go", did: "do", done: "do",
    has: "have", had: "have", was: "be", were: "be", been: "be",
    rang: "ring", fell: "fall", fallen: "fall", spent: "spend",
    lent: "lend", ate: "eat", eaten: "eat", took: "take",
    taken: "take", saw: "see", seen: "see", bought: "buy",
    thought: "think", brought: "bring", taught: "teach",
    caught: "catch", wrote: "write", written: "write",
    spoke: "speak", spoken: "speak", broke: "break",
    broken: "break", chose: "choose", chosen: "choose",
    drove: "drive", driven: "drive", gave: "give", given: "give",
    knew: "know", known: "know", grew: "grow", grown: "grow",
    began: "begin", begun: "begin", drank: "drink", drunk: "drink",
    sang: "sing", sung: "sing", sat: "sit", ran: "run",
    came: "come", became: "become", left: "leave", felt: "feel",
    kept: "keep", slept: "sleep", met: "meet", paid: "pay",
    said: "say", made: "make", found: "find", told: "tell",
    sold: "sell", sent: "send", built: "build", lost: "lose",
    won: "win", heard: "hear", understood: "understand",
    forgot: "forget", forgotten: "forget", wore: "wear",
    worn: "wear", drew: "draw", drawn: "draw", flew: "fly",
    flown: "fly", threw: "throw", thrown: "throw", shown: "show",
    risen: "rise", news: "news"
  };
  function tokenForms(w) {
    w = String(w || "").toLowerCase().replace(/'/g, "");
    /* Null-prototype map + own-property lookup: a plain {} made the
       word "constructor" match every due term via the inherited
       Object.prototype.constructor, locking/masking any line that
       contained it whenever anything was due. */
    var out = Object.create(null), add = function (x) { if (x) out[x] = 1; };
    add(w);
    if (Object.prototype.hasOwnProperty.call(IRREGULAR_BASE, w))
      add(IRREGULAR_BASE[w]);
    var undouble = function (x) {
      return /([bcdfghjklmnpqrstvwxz])\1$/.test(x) ? x.slice(0, -1) : x;
    };
    if (/ies$/.test(w) && w.length > 4) add(w.slice(0, -3) + "y");
    if (/ves$/.test(w) && w.length > 4) {
      add(w.slice(0, -3) + "f"); add(w.slice(0, -3) + "fe");
    }
    if (/es$/.test(w) && w.length >= 4) add(w.slice(0, -2));
    if (/s$/.test(w) && w.length >= 4 && !/(ss|is|us)$/.test(w))
      add(w.slice(0, -1));
    if (/ed$/.test(w) && w.length >= 5) {
      add(w.slice(0, -2)); add(w.slice(0, -1));
      add(undouble(w.slice(0, -2)));
    }
    if (/ing$/.test(w) && w.length >= 5) {
      var stem = w.slice(0, -3);
      add(stem); add(stem + "e"); add(undouble(stem));
      if (/y$/.test(stem)) add(stem.slice(0, -1) + "ie");
    }
    return out;
  }
  function tokenMatch(a, b) {
    if (a === b) return true;
    var fa = tokenForms(a), fb = tokenForms(b);
    for (var k in fa)
      if (fb[k] && (k.length >= 3 || k === "go" || k === "do"))
        return true;
    return false;
  }
  function containsTerm(text, term) {
    var want = termTokens(term);
    if (!want.length)
      return !!term && String(text == null ? "" : text).toLowerCase()
        .indexOf(String(term).toLowerCase()) >= 0;
    var got = termTokens(text);
    for (var i = 0; i + want.length <= got.length; i++) {
      var hit = true;
      for (var j = 0; j < want.length; j++)
        if (!tokenMatch(got[i + j], want[j])) { hit = false; break; }
      if (hit) return true;
    }
    return false;
  }
  /* Closed-book masking: hide lines that contain a due term. */
  function maskContent(content, dueTerms) {
    if (!dueTerms || !dueTerms.length) return content;
    return content.split("\n").map(function (line) {
      var hit = dueTerms.some(function (t) { return t && containsTerm(line, t); });
      return hit ? "🔒 今天到期抽测，测完再看这一行。" : line;
    }).join("\n");
  }

  /* Inline version for short labels (resource titles/notes): replace
     just the due term with a lock so the rest of the title stays
     readable. Whole-word/phrase, case-insensitive, longest first so
     "good morning" wins over "good"; no lookbehind (old iOS). */
  /* Token spans of a string after width-folding, mapped back to the
     original indexes: full-width letters (ｇｏｏｄ from a Chinese IME)
     tokenize as their half-width forms but mask the original span. */
  function maskTokens(s) {
    s = String(s == null ? "" : s);
    var folded = "", starts = [], ends = [];
    for (var i = 0; i < s.length;) {
      var ch = s[i], w = 1;
      var code = s.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < s.length) {
        ch = s.slice(i, i + 2); w = 2;
      }
      var f = foldWidth(ch);
      for (var j = 0; j < f.length; j++) {
        starts.push(i); ends.push(i + w);
      }
      folded += f; i += w;
    }
    var out = [], re = /[A-Za-z0-9]+(?:['\u2019\u2018][A-Za-z0-9]+)*/g, m;
    while ((m = re.exec(folded))) {
      out.push({
        /* Apostrophes are not identity: iOS smart punctuation turns
           don't into don’t in the user's own notes, and dont is the
           same answer typed without one. */
        norm: m[0].toLowerCase().replace(/['\u2019\u2018]/g, ""),
        start: starts[m.index], end: ends[m.index + m[0].length - 1]
      });
    }
    return out;
  }
  function maskInline(text, dueTerms) {
    var out = String(text == null ? "" : text);
    if (!dueTerms || !dueTerms.length) return out;
    /* Longest phrase first so "good morning" wins over "good". */
    var terms = dueTerms.filter(Boolean).map(function (t) {
      return { raw: String(t),
        toks: maskTokens(t).map(function (x) { return x.norm; }) };
    }).sort(function (a, b) {
      return b.toks.length - a.toks.length || b.raw.length - a.raw.length;
    });
    terms.forEach(function (term) {
      if (!term.toks.length) {
        /* No English tokens (Chinese meaning, symbol): literal match. */
        var esc = term.raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        out = out.replace(new RegExp("(^|[^A-Za-z])" + esc + "(?![A-Za-z])", "gi"),
          "$1\uD83D\uDD12");
        return;
      }
      /* Match the token sequence, like containsTerm: a literal regex
         for "good morning" leaked the phrase in titles/notes whenever
         it was written "good-morning", "good, morning", with double
         spaces/full-width letters, or when the due term itself carried
         trailing punctuation ("Nice to meet you." never masked
         "Nice to meet you too"). Whole tokens only, so "sheepish"
         still does not mask for "sheep"; the gap between phrase words
         must be short punctuation/space, never other words or Chinese
         text in between. */
      var toks = maskTokens(out), spans = [];
      for (var i = 0; i + term.toks.length <= toks.length; i++) {
        var hit = true;
        for (var j = 0; j < term.toks.length; j++) {
          if (!tokenMatch(toks[i + j].norm, term.toks[j])) { hit = false; break; }
          if (j > 0) {
            var gap = out.slice(toks[i + j - 1].end, toks[i + j].start);
            if (!/^[^\w\u4e00-\u9fff\n]{1,6}$/.test(gap)) { hit = false; break; }
          }
        }
        if (hit) {
          spans.push([toks[i].start, toks[i + term.toks.length - 1].end]);
          i += term.toks.length - 1;
        }
      }
      for (var k = spans.length - 1; k >= 0; k--)
        out = out.slice(0, spans[k][0]) + "\uD83D\uDD12" + out.slice(spans[k][1]);
    });
    return out;
  }

  /* Closed-book mask terms for everything due today. Masking used to
     collect only vocab/weak words, so a due grammar pattern
     ("My name is ...", "I am ... / You are ..."), a due pronunciation
     example (see/sheep) or a due wrong answer ("am; is", a dictation
     sentence, a Chinese meaning) stayed readable in resources, daily
     notes and bedtime listening before its test. Expand each due item
     to the phrases/words that would give its answer away. Single
     letters ("a", "r" spelling answers) are skipped: masking every
     line containing the word "a" would hide the whole resource. */
  function maskTermsForDue(items) {
    var out = [], seen = Object.create(null);
    function add(t) {
      t = String(t == null ? "" : t).trim().toLowerCase();
      if (t && !seen[t]) { seen[t] = 1; out.push(t); }
    }
    function addAnswer(t) {
      String(t == null ? "" : t).split(/[;；,，/]/).forEach(function (part) {
        part = part.trim();
        var toks = termTokens(part);
        if (toks.length && toks.every(function (w) { return w.length < 2; }))
          return;
        add(part);
      });
    }
    (items || []).forEach(function (it) {
      var d = (it && it.data) || {};
      if (it.kind === "weak") add(d.term);
      else if (it.kind === "wrong") {
        addAnswer(d.answer);
        (d.accept || []).forEach(addAnswer);
        if (d.audioText) add(d.audioText);
      } else if (it.kind === "ledger" && d.kind === "pronunciation") {
        var a = reviewAnswerFor(d);
        add(a.answer); (a.accept || []).forEach(add);
      } else if (it.kind === "ledger" && d.kind === "grammar") {
        String(d.term || "").split("/").forEach(function (alt) {
          alt = alt.replace(/\.\.\./g, " ").trim();
          var m = alt.match(/^([A-Za-z]+)-([A-Za-z]+)\s+(.*)$/);
          if (m) { add(m[1] + " " + m[3]); add(m[2] + " " + m[3]); }
          else add(alt);
        });
      } else if (it.kind === "ledger") add(d.term);
    });
    return out;
  }
  /* Long listening texts (up to 487 chars) spoken as one utterance stall
     mid-sentence in Chrome (~15s remote-voice bug), worse at slow speed,
     so the tail was never heard. Split into sentence-sized chunks
     (<=140 chars, merging neighbours so short lines stay one chunk) and
     let speak() queue them; words are never lost or reordered. */
  function speechChunks(text) {
    var MAX = 140;
    var s = String(text == null ? "" : text).replace(/\s+/g, " ")
      .replace(/\u0001/g, "").trim();
    if (s.length <= MAX) return [s];
    /* A dot inside 7.0 / e.g. / Dr. is not a sentence end: splitting
       there and rejoining with a space made TTS read "7. 0" / "e. g.".
       Protect those dots while splitting, restore them in the chunks. */
    s = s.replace(/\b(?:e\.g|i\.e|a\.m|p\.m|U\.K|U\.S|Dr|Mr|Mrs|Ms|St)\./gi,
      function (m) { return m.replace(/\./g, "\u0001"); });
    var prev;
    do { prev = s; s = s.replace(/(\d)\.(\d)/g, "$1\u0001$2"); } while (s !== prev);
    var sentences = s.match(/[^.!?]+[.!?]+["'”’)]*|[^.!?]+$/g) || [s];
    var pieces = [];
    sentences.forEach(function (sent) {
      sent = sent.trim();
      while (sent.length > MAX) {
        var cut = sent.lastIndexOf(", ", MAX);
        if (cut < 40) cut = sent.lastIndexOf(" ", MAX);
        /* Hard cut (no space/comma to break on): the remainder starts
           AT the cut, not after it — slice(cut + 1) dropped the
           character there and TTS spoke a mangled word. */
        var hard = cut < 1;
        if (hard) { cut = MAX;
          /* Hard cut counts UTF-16 units: landing between an emoji's
             surrogate halves handed TTS two lone surrogates, which
             errored / read as replacement chars and raised a false
             no-sound banner. Back off one unit so the pair stays
             together in the next chunk. */
          var hc = sent.charCodeAt(cut - 1);
          if (hc >= 0xD800 && hc <= 0xDBFF) cut--; }
        pieces.push(sent.slice(0, cut + (sent[cut] === "," ? 1 : 0)).trim());
        sent = sent.slice(hard ? cut : cut + 1).trim();
      }
      if (sent) pieces.push(sent);
    });
    var chunks = [], cur = "";
    pieces.forEach(function (p) {
      if (cur && (cur + " " + p).length > MAX) { chunks.push(cur); cur = p; }
      else cur = cur ? cur + " " + p : p;
    });
    if (cur) chunks.push(cur);
    if (!chunks.length) chunks = [s];
    return chunks.map(function (c) { return c.replace(/\u0001/g, "."); });
  }
  function validateNote(note) {
    /* Full-width English from a Chinese IME (ｈｅｌｌｏ) is still English,
       and so is the curly apostrophe a Chinese keyboard / iOS smart
       punctuation makes of can't / o'clock (can’t / o’clock) — those
       course words were rejected as "not English" and the notes step
       could not be finished with them. Fold ’‘ to ' before checking
       (the duplicate check then also sees can’t === can't). */
    var words = (note.hardWords || []).map(function (w) {
      return foldWidth(w).replace(/[’‘]/g, "'").trim();
    });
    if (words.length !== 3 || words.some(function (w) { return !/^[A-Za-z][A-Za-z' -]{1,}$/.test(w); }))
      return "第 1 项：填 3 个英文词，每个词至少 2 个字母。";
    if (new Set(words.map(function (w) { return w.toLowerCase(); })).size !== 3)
      return "第 1 项：3 个词不能填一样的。";
    if ((foldWidth(note.pattern || "").match(/[A-Za-z]+/g) || []).length < 3)
      return "第 2 项：写一整句英文，至少 3 个单词，比如 My name is Tom。";
    var cause = String(note.cause || "").trim();
    if (cause.length < 6 || /^(.)\1+$/.test(cause)) return "第 3 项：至少写 6 个字，说说为什么错，比如「重音记错了」。";
    return null;
  }
  /* Pattern display text carries Chinese annotations the English TTS
     voice garbles or skips mid-sentence: 14 patterns start with a
     【自查清单】/【自评清单】 label and day 1 ends with （回应加 too）,
     so the play button read the label instead of just the pattern.
     Speak only the English: drop bracketed/parenthesised Chinese and
     any remaining CJK, turn "A / B" alternatives into pauses (TTS
     otherwise says "slash"). Display text is untouched. */
  function patternSpeakText(pattern) {
    return String(pattern == null ? "" : pattern)
      .replace(/\.\.\./g, " ")
      .replace(/【[^】]*】/g, " ")
      .replace(/（[^）]*）/g, function (m) {
        return /[\u4e00-\u9fff]/.test(m) ? " " : m; })
      .replace(/\([^)]*[\u4e00-\u9fff][^)]*\)/g, " ")
      .replace(/[\u4e00-\u9fff]+/g, " ")
      .replace(/\s*\/\s*/g, ". ")
      .replace(/\s+/g, " ")
      .replace(/\s+([.,!?;:])/g, "$1")
      .trim();
  }
  var api = { INTERVALS: INTERVALS, REVIEW_CAP: REVIEW_CAP, QUIZ_COUNT: QUIZ_COUNT,
    todayStr: todayStr, addDays: addDays, reschedule: reschedule, normalize: normalize,
    normalizeEmail: normalizeEmail, normalizePassword: normalizePassword,
    speechChunks: speechChunks, patternSpeakText: patternSpeakText,
    gradeAnswer: gradeAnswer, synonymAccepts: synonymAccepts, meaningOverlap: meaningOverlap, sameAnswer: sameAnswer, skeletonOk: skeletonOk, skeletonSentenceOk: skeletonSentenceOk, patternSubOk: patternSubOk, capForTier: capForTier,
    quizCountForTier: quizCountForTier,
    vocabCountFor: vocabCountFor, estimateMinutes: estimateMinutes, reviewAnswerFor: reviewAnswerFor, planVocab: planVocab, buildReviewQueue: buildReviewQueue,
    compareVersion: compareVersion, isNewer: isNewer, shuffle: shuffle,
    PHONEME_PER_DAY: PHONEME_PER_DAY, phonemeQueue: phonemeQueue,
    phonemeBatch: phonemeBatch, inferPhonemeOffset: inferPhonemeOffset,
    containsTerm: containsTerm, maskContent: maskContent, maskInline: maskInline, maskTermsForDue: maskTermsForDue,
    validateNote: validateNote,
    recallDeadlineState: recallDeadlineState };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.IeltsLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
