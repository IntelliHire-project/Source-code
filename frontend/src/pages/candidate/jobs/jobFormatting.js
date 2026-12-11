// Use a consistent display format and handle vacancies without a valid date.
export function formatJobDate(value) {
  if (!value) return 'Not specified';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not specified';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Convert stored values such as "full-time" into readable labels.
export function formatJobLabel(value) {
  if (!value) return 'Not specified';
  return value.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('-');
}
