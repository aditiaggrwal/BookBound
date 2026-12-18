import { BrowserRouter, Route, Routes } from 'react-router'
import { Shell } from './components/ui'
import { BridgePage } from './pages/Bridge'
import { FavoritesPage } from './pages/Favorites'
import { ImportPage } from './pages/Import'
import { LandingPage } from './pages/Landing'
import { LibraryPage } from './pages/Library'
import { MapPage } from './pages/Map'
import { QuestsPage } from './pages/Soon'
import { ProfilePage } from './pages/Account'
import { AddBookPage } from './pages/AddBook'
import { ReviewPage } from './pages/Review'
import { TagReviewPage } from './pages/TagReview'

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/import/review" element={<ReviewPage />} />
          <Route path="/import/favorites" element={<FavoritesPage />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/tbr" element={<LibraryPage key="tbr" shelf="to-read" />} />
          <Route path="/quests" element={<QuestsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/signin" element={<ProfilePage key="signin" mode="signin" />} />
          <Route path="/add" element={<AddBookPage />} />
          <Route path="/bridge" element={<BridgePage />} />
          <Route path="/bridge/:id" element={<BridgePage />} />
          <Route path="/review/tags" element={<TagReviewPage />} />
          <Route path="*" element={<LandingPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
