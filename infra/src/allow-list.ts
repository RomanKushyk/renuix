// Who may sign in, where an environment keeps a list: dev does, production does not (Auth).

/** No list admits everyone; an empty one nobody, so a dev stack that was given none stays shut. */
export const allowListOf = (value: string | undefined) => {
  const clean = (email: string) => email.trim().toLowerCase();
  const listed = new Set(value?.split(',').map(clean).filter(Boolean));
  return (email: string) => value === undefined || listed.has(clean(email));
};
