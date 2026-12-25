import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-6 py-32">
      <h1 className="font-serif text-2xl font-semibold">There’s nothing at this address</h1>
      <p className="mt-2 text-muted">
        <Link className="text-accent underline underline-offset-2" href="/">
          Open your notebooks
        </Link>
      </p>
    </main>
  );
}
