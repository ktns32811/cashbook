// 話した言葉から「日付・入金/出金・金額・摘要」を読み取る（AIは使わない）
(function (root) {
  const KD = { "〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
  const SMALL = { "十": 10, "百": 100, "千": 1000 };
  const BIG = { "万": 1e4, "億": 1e8 };

  function toHalf(s) {
    return s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[，、](?=\d{3})/g, ",");
  }

  // "1万2380" "四万二千八百" "42,800" "千五百" → 数値
  function jpNumber(str) {
    const s = str.replace(/[,，]/g, "");
    if (/^\d+$/.test(s)) return Number(s);
    let total = 0, section = 0, num = null;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (/\d/.test(c)) {
        let j = i; while (j < s.length && /\d/.test(s[j])) j++;
        num = Number(s.slice(i, j)); i = j - 1;
      } else if (c in KD) {
        num = (num === null ? 0 : num * 10) + KD[c];
      } else if (c in SMALL) {
        section += (num === null ? 1 : num) * SMALL[c]; num = null;
      } else if (c in BIG) {
        section += num === null ? 0 : num;
        total += (section === 0 ? 1 : section) * BIG[c]; section = 0; num = null;
      } else return null;
    }
    return total + section + (num === null ? 0 : num);
  }

  const NUMCH = "0-9,〇零一二三四五六七八九十百千万億";
  const AMT_YEN = new RegExp("([" + NUMCH + "]+)\\s*円", "g");
  const AMT_ANY = new RegExp("[" + NUMCH + "]*[0-9〇零一二三四五六七八九十百千][" + NUMCH + "]*", "g");

  function findAmount(t) {
    let m, best = null;
    AMT_YEN.lastIndex = 0;
    while ((m = AMT_YEN.exec(t))) { const v = jpNumber(m[1]); if (v) { best = { v, i: m.index, len: m[0].length }; break; } }
    if (best) return best;
    // 円が付いていないとき：いちばん大きい数（日付の「12月4日」などを避ける）
    const noDate = t.replace(/[0-9〇一二三四五六七八九十]+\s*(月|日|時|分|個|本|枚|kg|キロ|人)/g, m => " ".repeat(m.length));
    AMT_ANY.lastIndex = 0;
    while ((m = AMT_ANY.exec(noDate))) { const v = jpNumber(m[0]); if (v && (!best || v > best.v)) best = { v, i: m.index, len: m[0].length }; }
    return best && best.v >= 10 ? best : null;
  }

  const OPENING = /(スタート|から始|はじめ|始まり|繰越|繰り越し|手元に.*ある|手元が|レジに.*ある|釣り?銭)/;
  const IN = /(売上|売り上げ|入った|入金|もらった|貰った|受け取|受取|回収|引き出|下ろした|おろした|入って|頂いた|いただいた|収入)/;
  const OUT = /(買|購入|払|仕入|預け|預入|代|料金|渡した|出金|使っ|使い|使う|支出|送料|手数料|交際費|経費)/;

  function direction(t) {
    if (/(預け|預入)/.test(t)) return "out";
    if (/(引き出|下ろした|おろした)/.test(t)) return "in";
    const i = IN.test(t), o = OUT.test(t);
    if (i && !o) return "in";
    if (o && !i) return "out";
    if (i && o) { // 両方あるときは「売上」系を優先、なければ後に出てきた方
      if (/(売上|売り上げ)/.test(t)) return "in";
      return t.search(OUT) > t.search(IN) ? "out" : "in";
    }
    return "";
  }

  // 音声の文字起こしで起きやすい、お金の言葉の聞き間違いを直す
  const FIX = [
    [/出勤(?=しま|した|する|です|として|[。、,\s]|$)/g, "出金"], [/(円\s*|として|で)出勤/g, "$1出金"], [/出筋/g, "出金"],
    [/入勤|乳金|入筋/g, "入金"],
    [/支入れ|紙入れ(?=て|た|し)/g, "仕入れ"],
    [/釣り線|釣線/g, "釣り銭"],
    [/預け居れ|預け要れ/g, "預け入れ"],
    [/交際日(?=で|を|に|と|、|\s|$)/g, "交際費"],
    [/収入院4|収入因子/g, "収入印紙"]
  ];
  function fixWords(t) { for (const [re, to] of FIX) t = t.replace(re, to); return t; }

  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

  function dateOf(t, today) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (/一昨日|おととい/.test(t)) { d.setDate(d.getDate() - 2); return ymd(d); }
    if (/昨日|きのう/.test(t)) { d.setDate(d.getDate() - 1); return ymd(d); }
    const m = t.match(/(\d{1,2}|[一二三四五六七八九十]{1,3})\s*月\s*の?\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*日/);
    if (m) {
      const mo = jpNumber(m[1]), da = jpNumber(m[2]);
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        let y = today.getFullYear(); if (mo > today.getMonth() + 1 + 1) y -= 1; // 1月に「12月30日」と言ったら前年
        return y + "-" + pad(mo) + "-" + pad(da);
      }
    }
    const m2 = t.match(/(\d{1,2}|[一二三四五六七八九十]{1,3})\s*日(?!本)/);
    if (m2 && /^(\d{1,2}|[一二三四五六七八九十]{1,3})\s*日/.test(t.trim())) {
      const da = jpNumber(m2[1]); if (da >= 1 && da <= 31) return today.getFullYear() + "-" + pad(today.getMonth() + 1) + "-" + pad(da);
    }
    return null;
  }

  const FILLER = /^(えー|ええと|えっと|あの|それと|あと|それから|そして|次に|で、|でー|今日は|今日|そうだな|そうですね)[、,\s]*/;
  function cleanMemo(t) {
    let m = t.trim(), prev;
    do {
      prev = m;
      m = m.replace(/^((\d{1,2}|[一二三四五六七八九十]{1,3})\s*月\s*の?\s*)?(\d{1,2}|[一二三四五六七八九十]{1,3})\s*日(?!本)(に|は|の)?[、,\s]*/, "")
        .replace(/^(\d{1,2}|[一二三四五六七八九十]{1,3})\s*月\s*の?[、,\s]*/, "")
        .replace(/^(一昨日|おととい|昨日|きのう)(は|に)?[、,\s]*/, "")
        .replace(FILLER, "").trim();
    } while (m !== prev);
    m = m.replace(/[\s、,]*(そして|次に|それから)?[\s、,]*$/, "").replace(/\s+/g, " ").trim();
    return m.slice(0, 80);
  }

  // 文章 → 明細の配列
  function parse(text, today) {
    today = today || new Date();
    const src = fixWords(toHalf(String(text || "")));
    // 文・改行で区切り、さらに「、」の前後が両方金額を持つなら分ける
    const pieces = [];
    for (const sent of src.split(/[。\n！!？?]+/)) {
      const parts = sent.split(/[、,](?![0-9]{3})|そして|それから|あと(?=[^でに])/);
      let buf = "";
      for (const p of parts) {
        if (findAmount(p) && buf && findAmount(buf)) { pieces.push(buf); buf = p; }
        else buf = buf ? buf + "、" + p : p;
      }
      if (buf.trim()) pieces.push(buf);
    }
    let carryDate = null, corr = null;
    const items = [];
    const CORR = /(今のは|いまのは)?\s*(間違い|まちがい|間違え|訂正)|じゃなくて|ではなくて|じゃなく/;
    function finishCorrection() {
      if (corr === null) return;
      const last = items[items.length - 1];
      const parts = corr.split(/じゃなくて|ではなくて|じゃなく/);
      const after = parts.length > 1 ? parts[parts.length - 1] : corr;
      if (last) {
        const nd = dateOf(after, today), na = findAmount(after);
        const what = [];
        if (nd) { last.date = nd; carryDate = nd; what.push("日付"); }
        if (na) { last.amount = na.v; what.push("金額"); }
        if (what.length) last.note = "言い直しに合わせて" + what.join("と") + "を直しました";
      }
      corr = null;
    }
    for (const raw of pieces) {
      let t = raw.trim();
      if (!t) continue;
      if (corr !== null) {
        if (findAmount(t) && !CORR.test(t) && !/^(そう|いや|あ|えっと)/.test(t)) finishCorrection();
        else { corr += " " + t; continue; }
      }
      const cm = t.search(CORR);
      if (cm >= 0) { corr = t.slice(cm); t = t.slice(0, cm).trim(); if (!t) continue; }
      const dt = dateOf(t, today);
      if (dt) carryDate = dt;
      const amt = findAmount(t);
      if (!amt) continue; // 金額のない文（「12月4日」だけ等）は日付だけ引き継ぐ
      const date = dt || carryDate || ymd(today);
      if (OPENING.test(t) && !/(売上|買|払|仕入)/.test(t)) {
        items.push({ kind: "opening", date, amount: amt.v, memo: cleanMemo(t) });
        continue;
      }
      const dir = direction(t);
      items.push({ kind: "entry", date, memo: cleanMemo(t), dir, amount: amt.v });
    }
    finishCorrection();
    // 今日から大きく離れた日付は、聞き間違いかもしれないので確認を促す
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    for (const it of items) {
      const [y, m, d] = it.date.split("-").map(Number);
      const diff = (new Date(y, m - 1, d).getTime() - t0) / 864e5;
      if (diff > 1 || diff < -62) it.warn = "日付が今日から離れています。聞き間違いでないか確かめてください";
    }
    return items;
  }

  const api = { parse, jpNumber, findAmount, direction, ymd, fixWords };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.CashParse = api;
})(this);
