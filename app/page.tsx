import type { Metadata } from "next";
import { ResistomeDrift } from "@/components/resistome/ResistomeDrift";

export const metadata: Metadata = {
  title: "Resistome Drift | Ocean Microbial Resistance",
  description:
    "A free-roam simulation of antibiotic resistance in the sea. Play one motile marine bacterium acquiring resistance genes by conjugation, transformation and transduction across a 20 km coastal-to-abyssal ocean.",
};

export default function GamePage() {
  return <ResistomeDrift />;
}
