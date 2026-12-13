/** A phone's row in the fight order: its own, a foe's, one that opens a card, or a plain label (house decision #232). */
export const PHONE_ROW = { own: "own", foe: "foe", card: "card", plain: "plain" } as const;
export type PhoneRow = (typeof PHONE_ROW)[keyof typeof PHONE_ROW];
