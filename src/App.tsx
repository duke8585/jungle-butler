import { Toaster } from "./components/Toaster";
import { TopBar } from "./components/TopBar";
import { Link, matchRoute, usePath } from "./lib/router";
import { Home } from "./pages/Home";
import { InfoPage } from "./pages/Info";
import { PlantPage } from "./pages/Plant";
import { PlantEditPage, PlantNewPage } from "./pages/PlantForm";
import { SettingsPage } from "./pages/Settings";
import { TaskFormPage } from "./pages/TaskForm";

function Page() {
  const route = matchRoute(usePath());
  switch (route.name) {
    case "home":
      return <Home />;
    case "settings":
      return <SettingsPage />;
    case "info":
      return <InfoPage />;
    case "plantNew":
      return <PlantNewPage roomId={route.roomId} />;
    case "plant":
      return <PlantPage id={route.id} openPhoto={route.openPhoto} />;
    case "plantEdit":
      return <PlantEditPage id={route.id} />;
    case "taskNew":
      return <TaskFormPage plantId={route.plantId} />;
    case "taskEdit":
      return <TaskFormPage plantId={route.plantId} taskId={route.taskId} />;
    case "notFound":
      return (
        <main className="page">
          <p>
            Nothing here. <Link href="/">Back to the agenda</Link>
          </p>
        </main>
      );
  }
}

export function App() {
  return (
    <>
      <TopBar />
      <Page />
      <Toaster />
    </>
  );
}
