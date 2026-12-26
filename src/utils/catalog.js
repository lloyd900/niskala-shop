// Aturan yang sama untuk hasil sinkronisasi dan baris lama di etalase.
// Jalur pemasok ditentukan oleh penanda [vipayment-game], bukan kelompok tampilan.
export const categoryLabels = {
  premium:'Aplikasi Premium', game:'Game', ebook:'E-Book', international:'Pulsa Internasional',
  emoney:'E-Money', voucher:'Voucher', pulsa:'Pulsa', tv:'TV Berlangganan',
  social:'Aplikasi Sosial', pln:'PLN', lainnya:'Lainnya',
};
export function catalogGroup({brand,category}) {
  const name = brand.trim().toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const kind = category.trim().toLowerCase();
  if (/^e-?book$/i.test(kind) || name==='e book') return 'ebook';
  if (/^pln\b|^token pln\b/.test(name) || /\bpln\b/.test(kind)) return 'pln';
  if (/^(voucher |po garena shell|itunes|apple gift card|google play|psn|playstation|steam wallet|garena shell|razer gold|megaxus|alfamart|indomaret|carrefour|transmart|bakmi gm|yoshinoya|tix id|ancol|jungleland|wifi id)/.test(name)) return 'voucher';
  if (/^(k vision|nex parabola|orange tv)\b/.test(name)||kind==='tv berlangganan') return 'tv';
  if (/^(likee|lita|zepeto)\b/.test(name)||kind==='aplikasi sosial') return 'social';
  if (/^(maxis|celcom|digi|globe|china topup|thailand topup|vietnam topup|smart pinoy|philippines smart|singtel|starhub|sun telecom|tune ?talk|u ?mobile|xox)\b/.test(name)||kind==='pulsa internasional') return 'international';
  if (/^(doku|go ?pay|ovo|dana|link ?aja|shopee ?pay|grab|maxim|bri brizzi|brizzi|mandiri e toll|tapcash bni)\b/.test(name) || /e-?money|e-?wallet|uang elektronik/.test(kind)) return 'emoney';
  if (/^generate qr upi$/.test(name)) return 'lainnya';
  // Bundel game tetap memakai akun pemain meski bonusnya langganan atau bernama voucher.
  if (/^(mobile legends?|free fire|call of duty|arena of valor|genshin|honor of kings|valorant|roblox|honkai|delta force|garena undawn|dynasty heroes|point blank|blood strike)\b/.test(name)) return 'game';
  if (/^(google gemini|gemini|perplexity|chat ?gpt|telegram|warp plus|getcontact|meitu|beautyplus|wink|avira|hma vpn|expressvpn|tiktok music|resso|rcti|vision plus|alight motion|bstation|canva|capcut|amazon prime|netflix|spotify|youtube|prime video|disney|adobe|grammarly|viu|wetv|vidio|viki|zoom|duolingo|loklok|iqiyi|picsart|hbo|crunchyroll|camscanner|apple music)\b/.test(name) || /aplikasi premium|streaming/.test(kind)) return 'premium';
  if (/^(telkomsel|xl|indosat|axis|smartfren|by u|tri|smart|3)\b/.test(name)) return 'pulsa';
  if (/voucher|gift card/.test(kind)) return 'voucher';
  if (/^pubgm?\b/.test(name) || /\bgame(s)?\b/.test(kind)) return 'game';
  if (/pulsa|data|sms|masa aktif|perdana|esim|roaming/.test(kind)) return 'pulsa';
  return 'lainnya';
}
