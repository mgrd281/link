import { blockSchema, type Block } from "@linkyo/blocks";
import { hasImage, isProjectSlug, MAX_EVENT_DATES, MAX_GALLERY_IMAGES, MAX_PROJECTS, RESERVED_PROJECT_SLUGS } from "@linkyo/blocks/rules";

import { blocksOf, MAX_CODE_LINES, slugProblem, zodFieldErrors, type FieldErrors } from "./page-rules";
import { isReachWay, reachesBy } from "./reach";

const codeLines = (text: string): number => text.replace(/\n+$/, "").split("\n").length;

function schemaErrors(block: Block, errors: FieldErrors) {
  const result = blockSchema.safeParse(block);
  if (result.success) return;
  zodFieldErrors(
    result.error.issues.map((issue) => ({
      path: issue.path,
      code: issue.code,
      origin: "origin" in issue ? String(issue.origin) : undefined,
      format: "format" in issue ? String(issue.format) : undefined,
    })),
    errors,
  );
}

/** What the portfolio blocks need beyond the schema, and the schema's problems in their own words. */
function portfolioErrors(block: Block, errors: FieldErrors, blocks: readonly Block[] | undefined) {
  switch (block.type) {
    case "project": {
      // A title or sentence of spaces alone says nothing (the card would have no name).
      if (!errors.title && block.title.trim() === "") errors.title = "required";
      if (!errors.summary && block.summary.trim() === "") errors.summary = "required";
      // The address in the owner's words: why it cannot be used, not "check this field".
      delete errors.slug;
      const slug = blocks ? slugProblem(block.slug, block.id, blocks) : isProjectSlug(block.slug) ? null : RESERVED_PROJECT_SLUGS.has(block.slug) ? "slugReserved" : "slugInvalid";
      if (slug) errors.slug = `portfolio.${slug}`;
      if (errors["year.to"] === "invalid") errors["year.to"] = "portfolio.yearOrder";
      if (block.code && codeLines(block.code.text) > MAX_CODE_LINES) errors["code.text"] = "portfolio.codeTooLong";
      // A confidential client has no name: the form clears it, so this only guards a hand-made block.
      if (errors.client === "invalid") errors.client = "portfolio.hideClientHint";
      if (blocks && !blocks.some((other) => other.id === block.id) && blocks.filter((other) => other.type === "project").length >= MAX_PROJECTS) errors.page = "portfolio.tooMany";
      break;
    }
    case "quotes":
      block.items.forEach((item, index) => {
        const path = `items.${String(index)}.consent`;
        if (errors[path] || !(item.consent as boolean)) errors[path] = "portfolio.quotes.consentMissing";
      });
      break;
    case "timeline":
      block.items.forEach((item, index) => {
        if (typeof item.years.to === "number" && item.years.to < item.years.from) errors[`items.${String(index)}.years.to`] = "portfolio.yearOrder";
      });
      break;
    case "contact":
      if (blocks?.some((other) => other.type === "contact" && other.id !== block.id)) errors.page = "portfolio.oneContact";
      // Another way leads where its kind says: a WhatsApp way to a chat, not to the phone's dialler.
      block.links?.forEach((link, index) => {
        const path = `links.${String(index)}.url`;
        if (!errors[path] && isReachWay(link.kind) && !reachesBy(link.kind, link.url)) errors[path] = link.kind === "email" ? "invalidEmail" : "invalid";
      });
      break;
    default:
      break;
  }
}

/**
 * Validates a block with the same schema the API uses, plus what a page needs to look finished
 * (an image block needs a picture). Returns the first problem per field, or null when it can be saved.
 * A picture without a description is never a problem: it waits in the editor (`shownPictures`).
 */
export function validateBlock(block: Block): FieldErrors | null {
  const errors: FieldErrors = {};
  schemaErrors(block, errors);
  if (block.type === "image" && !hasImage(block.image)) errors["image.src"] = "imageRequired";
  // A link's code in the owner's words: which signs it may have, not "check this field" (ADR 0094).
  if (block.type === "link" && errors.code === "invalid") errors.code = "codeChars";
  // Owner and repository come from the GitHub address: a problem with them is a problem with the link.
  if (block.type === "repo" && (errors.owner || errors.repo || errors.url)) {
    delete errors.owner;
    delete errors.repo;
    errors.url = "githubUrl";
  }
  if (block.type === "gallery") {
    if (block.images.length === 0) errors.images = "atLeastOne";
    // More photos than a gallery holds (an imported file, a hand-made page; the editors stop at the cap): the
    // cap in words, not the schema's "too long" (ADR 0096).
    if (block.images.length > MAX_GALLERY_IMAGES) errors.images = "limits.galleryTooMany";
    block.images.forEach((image, index) => {
      if (!hasImage(image)) errors[`images.${index}.src`] = "imageRequired";
    });
  }
  // No show of its own and no connected artist (the schema's check, ADR 0104): what to do about it, in words.
  if (block.type === "events" && block.feed === undefined && errors.items === "invalid") errors.items = "eventsEmpty";
  if (block.type === "events" && block.items.length > MAX_EVENT_DATES) errors.items = "limits.eventsTooMany";
  portfolioErrors(block, errors, blocksOf(block));
  return Object.keys(errors).length > 0 ? errors : null;
}
