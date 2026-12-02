export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-4 p-8">
      <h1 className="text-3xl font-semibold">Design System Starter</h1>
      <p>
        Tokens are generated into <code>src/styles/tokens.css</code> and components live in{" "}
        <code>src/components</code>. Run <code>pnpm storybook</code> to browse them.
      </p>
    </main>
  );
}
