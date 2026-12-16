export function normalizePhoneNumber(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62') && digits.length >= 10) {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith('8') && digits.length >= 8) {
    return `0${digits}`;
  }
  return digits;
}

export function phonesMatch(
  inputPhone: string | undefined | null,
  phone1: string | undefined | null,
  phone2: string | undefined | null,
): boolean {
  const cleanInput = normalizePhoneNumber(inputPhone);
  if (!cleanInput || cleanInput.length < 8) return false;
  const clean1 = normalizePhoneNumber(phone1);
  const clean2 = normalizePhoneNumber(phone2);
  return (Boolean(clean1) && clean1 === cleanInput) || (Boolean(clean2) && clean2 === cleanInput);
}
