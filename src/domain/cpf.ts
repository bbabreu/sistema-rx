export function normalizeCpf(cpf: string): string {
  return (cpf || '').replace(/\D/g, '').slice(0, 11);
}

export function formatCpf(cpf: string): string {
  const digits = normalizeCpf(cpf);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

export function isValidCpf(cpf: string): boolean {
  const digits = normalizeCpf(cpf);
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== Number(digits[10])) return false;

  return true;
}

export function generateValidCpf(seedNumber: number): string {
  const base = String(Math.abs(seedNumber) % 899999999 + 100000000).padStart(9, '0');
  let sum1 = 0;
  for (let i = 0; i < 9; i++) {
    sum1 += Number(base[i]) * (10 - i);
  }
  let d1 = (sum1 * 10) % 11;
  if (d1 === 10 || d1 === 11) d1 = 0;

  const base10 = base + String(d1);
  let sum2 = 0;
  for (let i = 0; i < 10; i++) {
    sum2 += Number(base10[i]) * (11 - i);
  }
  let d2 = (sum2 * 10) % 11;
  if (d2 === 10 || d2 === 11) d2 = 0;

  const result = base10 + String(d2);
  if (/^(\d)\1{10}$/.test(result)) {
    return generateValidCpf(seedNumber + 17);
  }
  return result;
}
