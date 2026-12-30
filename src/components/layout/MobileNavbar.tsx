import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { X, Home, Compass, Globe, User, LogOut, Search } from 'lucide-react';
import { useAuthStore } from '../../store/AuthStore';
import { useNavSearch } from '../../contexts/NavSearchContext';
import CheckInButton from './CheckInButton';
import HeaderWeather from './HeaderWeather';
import './MobileNavbar.css';

const SEARCH_ENABLED_PATHS = ['/tools/todo', '/tools/memo', '/tools/quick-reply', '/tools/cloud-clipboard', '/tools/account', '/nav'];

const bottomNavItems = [
  { icon: Home, label: '首页', path: '/', match: [] as string[] },
  { icon: Compass, label: '资讯', path: '/news', match: [] as string[] },
  { icon: Globe, label: '导航', path: '/nav', match: [] as string[] },
  { icon: User, label: '我的', path: '/login', match: ['/tools/profile'] },
];

const MobileNavbar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);
  const { searchQuery, handleSearch, clearSearch, performSearch } = useNavSearch();
  const [inputValue, setInputValue] = useState(searchQuery);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInputValue(searchQuery);
  }, [searchQuery]);

  const showSearch = SEARCH_ENABLED_PATHS.some(path => location.pathname.startsWith(path));

  const handleSearchChange = (query: string) => {
    setInputValue(query);
    handleSearch(query);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const getCurrentTabIndex = () => {
    const path = location.pathname;
    const matched = bottomNavItems.findIndex((item, index) =>
      index > 0 && (
        path === item.path ||
        path.startsWith(`${item.path}/`) ||
        item.match.some(prefix => path === prefix || path.startsWith(`${prefix}/`))
      )
    );
    return matched === -1 ? 0 : matched;
  };

  const currentTab = getCurrentTabIndex();

  const handleLogout = useCallback(async () => {
    await logout();
    navigate('/');
    setShowUserMenu(false);
  }, [logout, navigate]);

  const handleUserButtonClick = () => {
    if (isAuthenticated) {
      navigate('/tools/profile');
    } else {
      navigate('/login');
    }
  };

  const handleUserButtonRightClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isAuthenticated) {
      setShowUserMenu(true);
    }
  };

  const handleStatusDotClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isAuthenticated) {
      handleLogout();
    }
  };

  return (
    <>
      <header className="mobile-navbar__header sticky top-0 z-50">
        <div style={{ padding: 'var(--space-2)', paddingLeft: 'var(--space-4)', paddingRight: 'var(--space-4)' }}>
          <div className="flex items-center justify-between">
            <div className="flex items-center" style={{ gap: 'var(--space-2)' }} onClick={() => navigate('/')}>
              <img
                src="./favicon.svg"
                alt="ToolBox Logo"
                className="rounded-lg object-contain"
                style={{ width: 'calc(var(--space-5) * 0.7)', height: 'calc(var(--space-5) * 0.7)' }}
              />
              <span className="font-bold shine-text" style={{ fontSize: 'var(--text-sm)' }}>ToolBox</span>
            </div>

            {showSearch && (
              <div className="mx-3" style={{ width: '200px', maxWidth: 'calc(100vw - 160px)' }}>
                <div className="relative">
                  <input
                    placeholder="搜索..."
                    className="w-full px-3 py-1.5 pr-9 rounded-lg text-sm outline-none"
                    name="search"
                    type="search"
                    value={inputValue}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && performSearch(inputValue)}
                    style={{
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                      border: '1px solid var(--color-border)',
                      fontSize: 'var(--text-xs)',
                    }}
                  />
                  {inputValue && (
                    <button
                      onClick={clearSearch}
                      className="absolute right-7 top-1/2 transform -translate-y-1/2"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    onClick={() => performSearch(inputValue)}
                    className="absolute right-2 top-1/2 transform -translate-y-1/2"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center" style={{ gap: 'var(--space-1)' }}>
              {!showSearch && <HeaderWeather />}
              <CheckInButton compact />
            </div>
          </div>
        </div>
      </header>

      <nav className="mobile-navbar__bottom" aria-label="底部导航">
        <div className="mobile-navbar__bottom-inner">
          {bottomNavItems.map((item, index) => {
            const isActive = currentTab === index;
            return (
              <button
                key={item.path}
                onClick={index === bottomNavItems.length - 1 ? handleUserButtonClick : () => navigate(item.path)}
                onContextMenu={index === bottomNavItems.length - 1 ? handleUserButtonRightClick : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={`mobile-navbar__tab${isActive ? ' is-active' : ''}`}
              >
                {isActive && <span className="mobile-navbar__indicator" aria-hidden="true" />}
                <item.icon className="w-5 h-5" />
                <span className="font-medium" style={{ fontSize: 'var(--text-xs)' }}>{item.label}</span>
                {index === bottomNavItems.length - 1 && (
                  <span
                    className={`mobile-navbar__status-dot${isAuthenticated ? ' is-online' : ''}`}
                    onClick={handleStatusDotClick}
                    title={isAuthenticated ? '点击退出登录' : '未登录'}
                  />
                )}
              </button>
            );
          })}
        </div>

        {showUserMenu && (
          <div ref={menuRef} className="mobile-navbar__user-menu">
            <button onClick={handleLogout} className="mobile-navbar__user-item">
              <LogOut className="w-4 h-4" />
              退出登录
            </button>
          </div>
        )}
      </nav>
    </>
  );
};

export default MobileNavbar;
