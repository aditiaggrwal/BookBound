import { Link } from 'react-router'
import { Card } from '../components/ui'

export function QuestsPage() {
  return (
    <div className="pt-2">
      <h1 className="font-serif text-4xl">Quests</h1>
      <Card className="mt-6 max-w-2xl">
        <p>Quests are short paths of linked books you choose to follow. Paused and finished paths will live here.</p>
        <p className="mt-3 text-sm text-muted">For now, your current path is on the map, built from the bridges you open and keep.</p>
        <Link to="/bridge" className="mt-4 inline-block text-amber">
          Find a bridge
        </Link>
      </Card>
    </div>
  )
}

export function ProfilePage() {
  return (
    <div className="pt-2">
      <h1 className="font-serif text-4xl">Profile</h1>
      <Card className="mt-6 max-w-2xl">
        <p>Your reading shape, import history and data controls will live here.</p>
        <Link to="/import" className="mt-4 inline-block text-amber">
          Import a newer Goodreads export
        </Link>
      </Card>
    </div>
  )
}
