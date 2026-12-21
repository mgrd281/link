"use client";

import { Button, Icon } from "@linkyo/ui";
import { Check, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { Disclosure } from "../disclosure";
import { ListRow } from "../list";
import { ProgressBar } from "../progress-bar";
import { NAV_ANCHORS } from "../routes";
import type { HomeTaskKey } from "./progress";

export type { HomeTaskKey } from "./progress";

/** One step to a finished page; `run` opens the place that completes it. */
export interface HomeTask {
  /** "bookings": the setup of Buchungen (plan B6 item 4), which brings its own words. */
  key: HomeTaskKey | "bookings";
  icon: LucideIcon;
  done: boolean;
  run: () => void;
  /** The line under the step's title when it depends on the page (what "3 things" are, by kind). */
  hint?: string | undefined;
  /** A step's own title and button words (the booking step's, from Buchungen's messages). */
  title?: string | undefined;
  action?: string | undefined;
}

/** A step as a row: its icon, its title, a chevron. Done steps are ticked and struck through. */
export function TaskRow({ task }: { task: HomeTask }) {
  const t = useTranslations("app.home.checklist");
  return (
    <ListRow
      icon={task.done ? Check : task.icon}
      done={task.done}
      title={
        <>
          {task.title ?? t(`items.${task.key as HomeTaskKey}.title`)}
          {task.done ? <span className="sr-only"> {t("isDone")}</span> : null}
        </>
      }
      onClick={task.run}
    />
  );
}

/**
 * While the page is still being built: the one thing to do now, with the screen's only primary
 * button, then the steps after it as quiet rows, and what is done folded away. The steps keep their
 * order (`tasks` comes in it), so the next one is always the first that is still open. This card is
 * Home's only next step, and the one place that says how far along the page is ("2 of 6").
 */
export function NextStep({ tasks }: { tasks: readonly HomeTask[] }) {
  const t = useTranslations("app.home");
  const open = tasks.filter((task) => !task.done);
  const finished = tasks.filter((task) => task.done);
  const [step, ...later] = open;
  if (!step) return null;
  const progress = t("checklist.progress", { done: finished.length, total: tasks.length });

  return (
    <section aria-labelledby={NAV_ANCHORS.homeNext} className="grid grid-cols-1 gap-3 rounded-lg bg-group p-4 lg:gap-4 lg:border lg:border-line lg:p-6">
      {/* The eyebrow, the bar and the count on one line, so the button stays in a phone's first screen. */}
      <div className="flex items-center gap-3">
        {/* A jump target of the section panel: focusable by script, no ring of its own. */}
        <p id={NAV_ANCHORS.homeNext} tabIndex={-1} className="shrink-0 text-caption font-semibold text-fg-secondary outline-none">
          {t("next.eyebrow")}
        </p>
        <ProgressBar value={finished.length} max={tasks.length} label={t("checklist.title")} valueText={progress} className="min-w-0 flex-1" />
        {/* The bar says the same to screen readers. */}
        <p aria-hidden className="shrink-0 text-caption tabular-nums text-fg-secondary">
          {progress}
        </p>
      </div>

      <div className="flex items-start gap-4">
        <span className="grid size-control-lg shrink-0 place-items-center rounded-md bg-tinted text-tinted-fg">
          <Icon icon={step.icon} size="md" />
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <h2 className="text-title">
            {step.title ?? t(`checklist.items.${step.key as HomeTaskKey}.title`)}
          </h2>
          <p className="text-small font-regular text-fg-secondary">{step.hint ?? t(`checklist.items.${step.key as HomeTaskKey}.hint`)}</p>
        </div>
      </div>
      <Button variant="primary" size="lg" icon={step.icon} className="w-full sm:w-auto sm:justify-self-start" onClick={step.run}>
        {step.action ?? t(`next.actions.${step.key as HomeTaskKey}`)}
      </Button>

      {/* The rows run to the card's edges on phones; their icons line up with the content above. */}
      {later.length > 0 ? (
        // Safari (VoiceOver) drops the list semantics of a <ul> without bullets unless the role is set.
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- see above
        <ul role="list" className="-mx-4 border-t border-line">
          {later.map((task) => (
            <TaskRow key={task.key} task={task} />
          ))}
        </ul>
      ) : null}
      {finished.length > 0 ? (
        // Runs to the card's edges like the rows above (its content clips); the summary lines up with their text.
        <Disclosure summary={t("checklist.showDone", { count: finished.length })} className="-mx-4" triggerClassName="ms-16">
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- see above */}
          <ul role="list" className="pt-1">
            {finished.map((task) => (
              <TaskRow key={task.key} task={task} />
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </section>
  );
}
