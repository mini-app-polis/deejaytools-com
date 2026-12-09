/** An amount as the API gives it, in the currency's smallest unit, for reading: "$99", "$99.50". */
export function formatMoney(amount: number, currency: string): string {
  const options = { style: "currency", currency: currency.toUpperCase() } as const;
  const digits = new Intl.NumberFormat(undefined, options).resolvedOptions().maximumFractionDigits ?? 2;
  const value = amount / 10 ** digits;
  return new Intl.NumberFormat(undefined, {
    ...options,
    minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
  }).format(value);
}
