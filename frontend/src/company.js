// The company code comes from the signup link (?company=acme) and is remembered for next time
export const initialCompany = () =>
  new URLSearchParams(window.location.search).get('company') || localStorage.getItem('tm_company') || '';

export const rememberCompany = (code) => localStorage.setItem('tm_company', code.trim().toLowerCase());

export const signupLink = (code) => `${window.location.origin}/?company=${code}`;
