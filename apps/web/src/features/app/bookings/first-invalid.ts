/** A save found mistakes: the focus goes to the first field in the open sheet that has one, once React has marked it. */
export const toFirstInvalid = (within = "[role=dialog]"): void => {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`${within} [aria-invalid=true]`)?.focus());
};
