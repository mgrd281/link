import { creatorTokens, type CreatorTemplateId } from "../generated/creator-tokens";

/** The names of the templates, apart from the engine that draws them: a page that only checks a name loads only this (ADR 0137). */
export const TEMPLATE_IDS = Object.keys(creatorTokens.templates) as CreatorTemplateId[];
export const isTemplate = (id: string | undefined): id is CreatorTemplateId => !!id && Object.hasOwn(creatorTokens.templates, id);
