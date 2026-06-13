import { Bell, Search, Menu } from 'lucide-react';

export default function Header() {
  return (
    <header className="h-16 border-b border-white/10 bg-black/40 backdrop-blur-md sticky top-0 z-10 w-full">
      <div className="flex items-center justify-between h-full px-6">
        <div className="flex items-center gap-4">
          <button className="md:hidden p-2 text-gray-400 hover:text-white rounded-lg hover:bg-white/5">
            <Menu size={24} />
          </button>

          <div className="hidden md:flex relative group">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 group-focus-within:text-blue-400 transition-colors" />
            <input
              type="text"
              placeholder="Search..."
              className="w-64 bg-white/5 border border-white/10 rounded-full py-1.5 pl-10 pr-4 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50 transition-all"
            />
          </div>
        </div>

        <div className="flex items-center gap-4">
          <button className="p-2 text-gray-400 hover:text-white relative rounded-full hover:bg-white/5 transition-colors">
            <Bell size={20} />
            <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-blue-500 rounded-full border border-black"></span>
          </button>
        </div>
      </div>
    </header>
  );
}
