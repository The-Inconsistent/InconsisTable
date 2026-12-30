import type { PrepKind } from "@inconsistable/core-schema";

/** The prepared lines the page itself sends; exits are the footer's and the roster is the side panel's. */
export const PAGE_LINE_KINDS = ["reveals", "picks", "tests", "pools"] as const satisfies readonly PrepKind[];
