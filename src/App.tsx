import { Toaster } from "./components/Toaster";
import { Link, matchRoute, usePath } from "./lib/router";
import { Home } from "./pages/Home";

export function App() {
  const route = matchRoute(usePath());
  return (
    <>
      {route.name === "home" && <Home />}
      {route.name === "notFound" && (
        <main className="page">
          <p>
            Nothing here. <Link href="/">Back to the agenda</Link>
          </p>
        </main>
      )}
      <Toaster />
    </>
  );
}
