import { GraphRoute } from "@/components/grapher/graph-route";

export default async function Page({ params }: PageProps<"/g/[graphId]">) {
  const { graphId } = await params;
  return <GraphRoute graphId={graphId} />;
}
