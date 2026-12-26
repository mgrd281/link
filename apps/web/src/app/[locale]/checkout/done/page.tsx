import { setRequestLocale } from "next-intl/server";

import { connectId } from "@/features/app/assistants/before-welcome";
import { CheckoutDone } from "@/features/payments/checkout-service";

interface Props {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ session_id?: string | string[]; product?: string | string[]; connect?: string | string[] }>;
}

/** Where Stripe returns to after a payment (`?session_id=…`, Pro adds `&product=pro`, and `&connect=…` from an AI assistant). */
export default async function Page({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { session_id: session, product, connect } = await searchParams;
  return <CheckoutDone sessionId={typeof session === "string" && session !== "" ? session : null} pro={product === "pro"} connect={typeof connect === "string" ? connectId(connect) : null} />;
}
