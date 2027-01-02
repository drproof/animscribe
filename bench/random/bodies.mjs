// SET=hand: 21 gebaute Körper, sonst NB Zufallskörper ab FROM
export const { bodies } = await import(process.env.SET === 'hand' ? './hand.mjs' : './random.mjs');
