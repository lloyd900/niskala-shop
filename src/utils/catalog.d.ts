export function catalogGroup(item:{brand:string,category:string}):'game'|'voucher'|'premium'|'ebook'|'pulsa'|'pln'|'emoney'|'lainnya'|'international'|'tv'|'social'
export const categoryLabels:Record<ReturnType<typeof catalogGroup>,string>
