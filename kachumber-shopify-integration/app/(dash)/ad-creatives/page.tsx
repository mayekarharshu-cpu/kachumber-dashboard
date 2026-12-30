import { prepare, PageHeader } from "../../ui";
import AdCreativeMaker from "../../ad-creative-maker";

export const dynamic = "force-dynamic";

export default async function AdCreativesPage() {
  await prepare();
  return <>
    <PageHeader title="Ad creatives" kicker="Marketing · Image ads" />
    <AdCreativeMaker />
  </>;
}
