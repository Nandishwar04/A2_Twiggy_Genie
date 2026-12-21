/** Money is stored as integer paise and only converted to rupees at the API boundary. */
export const toPaise = (rupees: number) => Math.round(rupees * 100);
export const toRupees = (paise: number) => Math.round(paise) / 100;

/** Orders above this total always need an additional explicit approval. */
export const HIGH_VALUE_THRESHOLD_PAISE = 2000_00;
