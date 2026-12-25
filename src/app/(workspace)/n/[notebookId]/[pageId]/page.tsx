import { PageRoute } from "@/components/page/page-route";

export default async function Page({ params }: PageProps<"/n/[notebookId]/[pageId]">) {
  const { notebookId, pageId } = await params;
  return <PageRoute key={pageId} notebookId={notebookId} pageId={pageId} />;
}
