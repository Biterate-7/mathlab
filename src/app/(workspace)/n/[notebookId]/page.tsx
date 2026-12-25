import { NotebookRoute } from "@/components/shell/home-route";

export default async function Notebook({ params }: PageProps<"/n/[notebookId]">) {
  return <NotebookRoute notebookId={(await params).notebookId} />;
}
