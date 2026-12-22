// A 10-digit staff code: digits suit a phone keypad, and ten of them can't be found by trying numbers.
export function newStaffCode() {
  const digits = [];
  while (digits.length < 10) {
    // 250-255 would make 0-5 more likely than the rest.
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) if (byte < 250 && digits.length < 10) digits.push(byte % 10);
  }
  return digits.join("");
}
