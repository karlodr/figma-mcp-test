import { Button } from "@/components";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 p-8">
      <h1 className="text-heading-3xl">Design System Starter</h1>
      <p className="text-text-l text-content-default-secondary">
        Tokens live in <code>src/styles/tokens.css</code>. Components live in{" "}
        <code>src/components</code>. Run <code>pnpm storybook</code> to browse them.
      </p>
      <div className="flex gap-3">
        <Button>Primary action</Button>
        <Button variant="outline">Secondary action</Button>
      </div>
    </main>
  );
}
