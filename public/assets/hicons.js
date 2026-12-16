/* SHOYO habit icons: thin line icons that match the rest of the interface.
   Drawings from Lucide (https://lucide.dev), ISC License,
   Copyright (c) 2026 Lucide Icons and Contributors. */
(() => {
  const ICONS = {
    "code": ["Code","<path d=\"m18 16 4-4-4-4\"/><path d=\"m6 8-4 4 4 4\"/><path d=\"m14.5 4-5 16\"/>"],
    "laptop": ["Laptop","<path d=\"M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z\"/><path d=\"M20.054 15.987H3.946\"/>"],
    "keyboard": ["Typing","<path d=\"M10 8h.01\"/><path d=\"M12 12h.01\"/><path d=\"M14 8h.01\"/><path d=\"M16 12h.01\"/><path d=\"M18 8h.01\"/><path d=\"M6 8h.01\"/><path d=\"M7 16h10\"/><path d=\"M8 12h.01\"/><rect width=\"20\" height=\"16\" x=\"2\" y=\"4\" rx=\"2\"/>"],
    "book": ["Reading","<path d=\"M12 5v16\"/><path d=\"M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z\"/>"],
    "study": ["Study","<path d=\"M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z\"/><path d=\"M22 10v6\"/><path d=\"M6 12.5V16a6 3 0 0 0 12 0v-3.5\"/>"],
    "pen": ["Writing","<path d=\"M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4\"/><path d=\"M2 6h4\"/><path d=\"M2 10h4\"/><path d=\"M2 14h4\"/><path d=\"M2 18h4\"/><path d=\"M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z\"/>"],
    "brain": ["Thinking","<path d=\"M12 18V5\"/><path d=\"M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4\"/><path d=\"M17.707 6.294A3 3 0 1 0 12 5a3 3 0 1 0-5.707 1.294\"/><path d=\"M17.996 5.125a4 4 0 0 1 2.526 5.77\"/><path d=\"M18 18a4 4 0 0 0 2-7.465\"/><path d=\"M19.967 17.482a4 4 0 1 1-7.967.517 4 4 0 1 1-7.967-.517\"/><path d=\"M6 18a4 4 0 0 1-2-7.465\"/><path d=\"M6.004 5.125a4 4 0 0 0-2.526 5.77\"/>"],
    "lotus": ["Meditation","<path d=\"M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1\"/><circle cx=\"12\" cy=\"8\" r=\"2\"/><path d=\"M12 10v12\"/><path d=\"M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5\"/><path d=\"M12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5\"/>"],
    "mic": ["Speaking","<path d=\"M12 19v3\"/><path d=\"M19 10v2a7 7 0 0 1-14 0v-2\"/><rect x=\"9\" y=\"2\" width=\"6\" height=\"13\" rx=\"3\"/>"],
    "speech": ["Talking","<path d=\"M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z\"/><path d=\"M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1\"/>"],
    "languages": ["Language","<path d=\"m5 8 6 6\"/><path d=\"m4 14 6-6 2-3\"/><path d=\"M2 5h12\"/><path d=\"M7 2h1\"/><path d=\"m22 22-5-10-5 10\"/><path d=\"M14 18h6\"/>"],
    "dumbbell": ["Gym","<path d=\"M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z\"/><path d=\"m2.5 21.5 1.4-1.4\"/><path d=\"m20.1 3.9 1.4-1.4\"/><path d=\"M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z\"/><path d=\"m9.6 14.4 4.8-4.8\"/>"],
    "run": ["Running","<path d=\"M14 21v-3.599a2 2 0 0 0-.857-1.64l-1.886-1.314a2 2 0 0 1-.74-2.317L12 8\"/><path d=\"M19 11h-2.173a1 1 0 0 1-.835-.45L14.904 8.9a2 2 0 0 0-1.67-.9H9.597a2 2 0 0 0-1.485.66L6 11\"/><path d=\"M4 19h2.354a2 2 0 0 0 1.725-.988l.58-.988\"/><circle cx=\"13\" cy=\"4\" r=\"1\" fill=\"currentColor\"/>"],
    "walk": ["Walking","<path d=\"M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0\"/><path d=\"M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0\"/><path d=\"M16 17h4\"/><path d=\"M4 13h4\"/>"],
    "bike": ["Cycling","<path d=\"M12 17.5v-2.672a2 2 0 0 0-.586-1.414l-2.006-2.006a.5.5 0 0 1 .053-.754l3.116-2.337a.5.5 0 0 1 .716.123l1.113 1.67a2 2 0 0 0 1.664.89H17\"/><circle cx=\"16\" cy=\"5\" r=\"1\" fill=\"currentColor\"/><circle cx=\"18.5\" cy=\"17.5\" r=\"3.5\"/><circle cx=\"5.5\" cy=\"17.5\" r=\"3.5\"/>"],
    "swim": ["Swimming","<path d=\"m11 10-4 5\"/><path d=\"M2 15q2.5 2 5 0t5 0 5 0 5 0\"/><path d=\"M2 20q2.5 2 5 0t5 0 5 0 5 0\"/><path d=\"M6 4s.17 4.706 5 6c.978.262 2.092.617 2.745 1C16.315 12.507 17 15 17 15\"/><circle cx=\"14.914\" cy=\"6.414\" r=\"1\" fill=\"currentColor\"/>"],
    "heart": ["Health","<path d=\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\"/><path d=\"M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27\"/>"],
    "water": ["Water","<path d=\"M5.116 4.104A1 1 0 0 1 6.11 3h11.78a1 1 0 0 1 .994 1.105L17.19 20.21A2 2 0 0 1 15.2 22H8.8a2 2 0 0 1-2-1.79z\"/><path d=\"M6 12a5 5 0 0 1 6 0 5 5 0 0 0 6 0\"/>"],
    "salad": ["Eating well","<path d=\"M19.496 12a2.5 2.5 0 0 0 .399-2.214A2 2 0 0 0 20.32 6.5 2 2 0 0 0 19 3a2 2 0 0 0-1.5.68 2 2 0 0 0-3.287.424 2.5 2.5 0 0 0-3.189 2.06A3 3 0 0 0 12 12l4-4\"/><path d=\"M4 12a1 1 0 0 0-.99 1.133A9 9 0 0 0 12 21a9 9 0 0 0 8.99-7.867A1 1 0 0 0 20 12z\"/><path d=\"M7 21h10\"/><path d=\"M9.85 6.907A3.5 3.5 0 0 0 5.05 12\"/>"],
    "apple": ["Fruit","<path d=\"M12 6.528V3a1 1 0 0 1 1-1\"/><path d=\"M18.237 21A15 15 0 0 0 22 11a6 6 0 0 0-10-4.472A6 6 0 0 0 2 11a15.1 15.1 0 0 0 3.763 10 3 3 0 0 0 3.648.648 5.5 5.5 0 0 1 5.178 0A3 3 0 0 0 18.237 21\"/>"],
    "coffee": ["Coffee","<path d=\"M10 2v2\"/><path d=\"M14 2v2\"/><path d=\"M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1\"/><path d=\"M6 2v2\"/>"],
    "pill": ["Medicine","<path d=\"m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7\"/><path d=\"m8.5 8.5 7 7\"/>"],
    "sunrise": ["Early rise","<path d=\"M12 3v6\"/><path d=\"M16 17a4 4 0 0 0-8 0\"/><path d=\"m19.07 9.93-1.41 1.41\"/><path d=\"M2 17h2\"/><path d=\"M20 17h2\"/><path d=\"M22 21H2\"/><path d=\"m4.93 9.93 1.41 1.41\"/><path d=\"m9 6 3-3 3 3\"/>"],
    "moon": ["Sleep","<path d=\"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401\"/>"],
    "alarm": ["On time","<circle cx=\"12\" cy=\"13\" r=\"8\"/><path d=\"M12 9v4l2 2\"/><path d=\"M5 3 2 6\"/><path d=\"m22 6-3-3\"/><path d=\"M6.38 18.7 4 21\"/><path d=\"M17.64 18.67 20 21\"/>"],
    "phone": ["Phone","<rect x=\"6\" y=\"2\" width=\"12\" height=\"20\" rx=\"2\" ry=\"2\"/><path d=\"M12 18h.01\"/>"],
    "music": ["Music","<path d=\"M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19\"/><circle cx=\"18\" cy=\"16\" r=\"3\"/><circle cx=\"6\" cy=\"19\" r=\"3\"/>"],
    "guitar": ["Guitar","<path d=\"m11.9 12.1 4.514-4.514\"/><path d=\"M20.1 2.3a1 1 0 0 0-1.4 0l-1.114 1.114A2 2 0 0 0 17 4.828v1.344a2 2 0 0 1-.586 1.414A2 2 0 0 1 17.828 7h1.344a2 2 0 0 0 1.414-.586L21.7 5.3a1 1 0 0 0 0-1.4z\"/><path d=\"m6 16 2 2\"/><path d=\"M8.23 9.85A3 3 0 0 1 11 8a5 5 0 0 1 5 5 3 3 0 0 1-1.85 2.77l-.92.38A2 2 0 0 0 12 18a4 4 0 0 1-4 4 6 6 0 0 1-6-6 4 4 0 0 1 4-4 2 2 0 0 0 1.85-1.23z\"/>"],
    "piano": ["Piano","<path d=\"M10 13v4\"/><path d=\"M14 13v4\"/><path d=\"M18 13v4\"/><path d=\"M2 13h20\"/><path d=\"M22 11.5A3.5 3.5 0 0 0 18.5 8a3.52 3.52 0 0 1-3.173-2A7 7 0 0 0 2 9v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2z\"/><path d=\"M6 13v4\"/>"],
    "palette": ["Art","<path d=\"M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\"/><circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/>"],
    "camera": ["Photo","<path d=\"M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z\"/><circle cx=\"12\" cy=\"13\" r=\"3\"/>"],
    "wallet": ["Money","<path d=\"M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1\"/><path d=\"M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4\"/>"],
    "target": ["Goal","<circle cx=\"12\" cy=\"12\" r=\"10\"/><circle cx=\"12\" cy=\"12\" r=\"6\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/>"],
    "tasks": ["Plan","<path d=\"M13 5h8\"/><path d=\"M13 12h8\"/><path d=\"M13 19h8\"/><path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/>"],
    "clean": ["Clean","<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\"/><path d=\"M20 2v4\"/><path d=\"M22 4h-4\"/><circle cx=\"4\" cy=\"20\" r=\"2\"/>"],
    "sprout": ["Plants","<path d=\"M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3\"/><path d=\"M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4\"/><path d=\"M5 21h14\"/>"],
    "pray": ["Gratitude","<path d=\"M11 14h2a2 2 0 0 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16\"/><path d=\"m14.45 13.39 5.05-4.694C20.196 8 21 6.85 21 5.75a2.75 2.75 0 0 0-4.797-1.837.276.276 0 0 1-.406 0A2.75 2.75 0 0 0 11 5.75c0 1.2.802 2.248 1.5 2.946L16 11.95\"/><path d=\"m2 15 6 6\"/><path d=\"m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a1 1 0 0 0-2.75-2.91\"/>"],
  };;
  // Older habits were made with an emoji: the habit's name picks the icon first
  // (an emoji is often a loose match), then the emoji, then a neutral mark.
  const BY_NAME = [
    [/dsa|code|coding|leet|program|algo|dev\b|python|java\b|c\+\+/i, 'code'],
    [/typ/i, 'keyboard'],
    [/medit|medid|yoga|breath|mindful/i, 'lotus'],
    [/spok|speak|talk|commun|voice|english|speech|pronun/i, 'mic'],
    [/japan|french|spanish|german|hindi|language|duolingo|vocab/i, 'languages'],
    [/\bread|book|novel|kindle/i, 'book'],
    [/stud|exam|class|course|college|revis|learn/i, 'study'],
    [/writ|journal|diary|note|blog/i, 'pen'],
    [/gym|workout|lift|exercis|push.?up|fitness|strength/i, 'dumbbell'],
    [/\brun|jog|sprint/i, 'run'],
    [/walk|\bsteps?\b/i, 'walk'],
    [/cycl|bike/i, 'bike'],
    [/swim/i, 'swim'],
    [/water|drink|hydrat/i, 'water'],
    [/\beat|diet|food|salad|meal|veg|cook|protein/i, 'salad'],
    [/fruit/i, 'apple'],
    [/coffee|tea\b/i, 'coffee'],
    [/medic|vitamin|pill|supplement/i, 'pill'],
    [/early|wake|morning|sunrise/i, 'sunrise'],
    [/sleep|bed|night/i, 'moon'],
    [/phone|screen|social|insta|scroll|reels/i, 'phone'],
    [/guitar/i, 'guitar'], [/piano|keys/i, 'piano'], [/music|\bsing|song/i, 'music'],
    [/draw|paint|\bart\b|sketch|design/i, 'palette'], [/photo|camera/i, 'camera'],
    [/money|sav|budget|spend|invest|financ/i, 'wallet'],
    [/think|puzzle|solve|chess|brain|memory/i, 'brain'],
    [/plant|garden/i, 'sprout'], [/plan|todo|task/i, 'tasks'], [/goal|focus|deep/i, 'target'],
    [/clean|skin|tidy/i, 'clean'],
    [/pray|gratitud|thank/i, 'pray'], [/health|cardio|heart/i, 'heart'],
  ];
  const BY_EMOJI = { '📖': 'book', '📚': 'book', '📕': 'book', '💻': 'laptop', '🖥': 'laptop', '⌨': 'keyboard', '🧘': 'lotus',
    '🥗': 'salad', '🥦': 'salad', '🍎': 'apple', '🍏': 'apple', '💧': 'water', '🚰': 'water', '🗣': 'mic', '🎤': 'mic', '🎙': 'mic',
    '🧠': 'brain', '🌅': 'sunrise', '🌄': 'sunrise', '☀': 'sunrise', '🏋': 'dumbbell', '💪': 'dumbbell', '🏃': 'run', '🚶': 'walk',
    '🚴': 'bike', '🏊': 'swim', '😴': 'moon', '🛌': 'moon', '🌙': 'moon', '✍': 'pen', '📝': 'pen', '🎸': 'guitar', '🎹': 'piano',
    '🎵': 'music', '🎶': 'music', '🎧': 'music', '💃': 'music', '💰': 'wallet', '💵': 'wallet', '📵': 'phone', '📱': 'phone', '🙏': 'pray',
    '🎯': 'target', '⏰': 'alarm', '📷': 'camera', '🎨': 'palette', '🌱': 'sprout', '🪴': 'sprout', '☕': 'coffee', '🍵': 'coffee',
    '💊': 'pill', '❤': 'heart', '🎓': 'study', '✅': 'tasks', '🧹': 'clean' };
  // The icon a habit shows: chosen in Settings, else made with one, else guessed.
  function key(h) {
    if (h.look && ICONS[h.look]) return h.look;
    if (ICONS[h.icon]) return h.icon;
    const byName = BY_NAME.find(([re]) => re.test(h.name || ''));
    if (byName) return byName[1];
    const e = String(h.icon || '').replace(/\uFE0F/g, '');
    for (const ch of [...e]) if (BY_EMOJI[ch]) return BY_EMOJI[ch];
    return 'target';
  }
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${(ICONS[k] || ICONS.target)[1]}</svg>`;
  window.HICONS = { list: Object.keys(ICONS), label: (k) => (ICONS[k] || ICONS.target)[0], key, svg, of: (h) => svg(key(h)), guess: (name) => (BY_NAME.find(([re]) => re.test(name || '')) || [])[1] || '' };
})();
