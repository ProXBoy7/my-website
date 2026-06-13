export default function Dashboard() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">Dashboard</h1>
        <p className="text-gray-400 mt-1">Welcome back. Here is an overview of your academic journey.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-card p-6">
          <h3 className="text-lg font-medium text-white">Current Level</h3>
          <p className="text-3xl font-bold text-blue-400 mt-2">12</p>
        </div>
        <div className="glass-card p-6">
          <h3 className="text-lg font-medium text-white">Total XP</h3>
          <p className="text-3xl font-bold text-purple-400 mt-2">5,420</p>
        </div>
        <div className="glass-card p-6">
          <h3 className="text-lg font-medium text-white">Active Quests</h3>
          <p className="text-3xl font-bold text-green-400 mt-2">3</p>
        </div>
      </div>
    </div>
  );
}
