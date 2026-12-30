/** The notebook's views, in the order the switch shows them (#218); HERE only once a place was shown (#470). */
export const NOTEBOOK_VIEWS = ["here", "inbox", "mission", "archive"] as const;
export type NotebookView = (typeof NOTEBOOK_VIEWS)[number];
