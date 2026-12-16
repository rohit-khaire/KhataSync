/** Money is integer paise everywhere. */
export function rupees(paise: number): string {
  const r = paise / 100;
  const whole = Number.isInteger(r);
  return '₹' + r.toLocaleString('en-IN', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export const toPaise = (rupeesValue: number) => Math.round(rupeesValue * 100);
