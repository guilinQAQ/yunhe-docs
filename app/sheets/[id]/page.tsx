import SheetClient from "./SheetClient";
export default function SheetPage({ params }: { params: Promise<{ id: string }> }) {
  return <SheetPageContent params={params} />;
}
async function SheetPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SheetClient id={id} />;
}
