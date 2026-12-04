import TeamsView from "@/components/TeamsView";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TeamsView teamId={decodeURIComponent(id)} />;
}
