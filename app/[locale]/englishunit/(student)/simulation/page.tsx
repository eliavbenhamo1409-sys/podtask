import { setRequestLocale } from "next-intl/server";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { SimulationScreen } from "@/components/english-unit/student/simulation";

/** The full simulation: whether she can take one, the one she left open, and the ones she took. */
export default async function SimulationPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <SimulationScreen initial={euPrefetch("student.simulation_view", {})} />;
}
