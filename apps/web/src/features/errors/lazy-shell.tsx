"use client";

import dynamic from "next/dynamic";

/** The dashboard's "not found" inside its frame, loaded when it is shown: a segment's not-found file comes with every route below it (ADR 0008). */
export const ShellNotFound = dynamic(() => import("./shell-screens").then((module) => module.ShellNotFound));
