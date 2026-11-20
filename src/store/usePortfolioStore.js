import { create } from 'zustand';

export const SECTIONS = {
  about: {
    id: 'about',
    title: 'About Me',
    tagline: 'ECE Undergrad • Systems & Software Engineer',
    position: [-9, 0, -8],
    color: '#f6ad55',
    accent: 'from-amber-500 to-orange-400',
    description:
      'Electronics & Communication Engineering (ECE) undergrad bridging low-level hardware knowledge with scalable software engineering. Focused on performance-critical systems, distributed computing, and high-throughput network architectures.',
    details: [
      {
        label: 'Foundation',
        text: 'Strong grounding in computer architecture, memory hierarchies, digital design, and signal processing.'
      },
      {
        label: 'Philosophy',
        text: 'Zero-cost abstractions, deterministic latency, and deep mechanical sympathy with underlying OS and silicon.'
      },
      {
        label: 'Interests',
        text: 'Operating system kernels, high-concurrency network servers, low-latency communication, and interactive graphics.'
      }
    ]
  },
  projects: {
    id: 'projects',
    title: 'Featured Projects',
    tagline: 'High-Performance Systems & Interactive Web Worlds',
    position: [9, 0, -8],
    color: '#4fd1c5',
    accent: 'from-teal-400 to-emerald-500',
    items: [
      {
        title: 'C++/Linux Reverse Proxy & Load Balancer',
        tags: ['C++20', 'Linux epoll', 'Event Loop', 'Non-blocking I/O'],
        summary:
          'High-throughput reverse proxy handling 100k+ concurrent connections with sub-millisecond tail latency using edge-triggered epoll, custom buffer pools, and active upstream health probing.'
      },
      {
        title: 'In-Memory Distributed Key-Value Store',
        tags: ['C++', 'TCP/IP Sockets', 'WAL', 'LRU Cache', 'LSM Engine'],
        summary:
          'Fast thread-safe in-memory store featuring Write-Ahead Logging for persistence, lock-striping for concurrent mutations, and a custom binary wire protocol.'
      },
      {
        title: '3D Interactive Studio Ghibli Shallow-Water World',
        tags: ['Three.js', 'React Three Fiber', 'Zustand', 'Web Audio API'],
        summary:
          'Locked 60 FPS interactive portfolio pond on integrated graphics with analytical physics, click-to-move pathing, dual-mode mini-game, and procedural audio synthesis.'
      }
    ]
  },
  skills: {
    id: 'skills',
    title: 'Technical Skills & CP',
    tagline: 'Low-Level Systems, DSA & Full-Stack Capabilities',
    position: [-9, 0, 8],
    color: '#818cf8',
    accent: 'from-indigo-400 to-purple-500',
    groups: [
      {
        category: 'Core Languages',
        skills: ['C++ (17/20)', 'C', 'Python', 'JavaScript (ESNext)', 'TypeScript', 'SQL']
      },
      {
        category: 'Systems & Engineering',
        skills: ['Linux Kernel & POSIX', 'Computer Networks', 'Operating Systems', 'Memory Management', 'Multithreading & Concurrency', 'Docker', 'Git']
      },
      {
        category: 'Algorithms & Competitive Programming',
        skills: ['Advanced DSA (Graphs, Trees, DP, Segment Trees)', 'Codeforces active solver', 'LeetCode (Problem Solving & Optimization)']
      },
      {
        category: 'Full Stack & Graphics',
        skills: ['React.js', 'Node.js', 'Express', 'MongoDB', 'Three.js / React Three Fiber', 'REST APIs', 'Tailwind CSS']
      }
    ]
  },
  contact: {
    id: 'contact',
    title: 'Get In Touch',
    tagline: 'Open for Software Engineering & Systems Roles',
    position: [9, 0, 8],
    color: '#f472b6',
    accent: 'from-pink-400 to-rose-500',
    description:
      "Whether you're looking for a passionate systems engineer, want to discuss C++ performance, or just want to chat about tech, feel free to reach out!",
    links: [
      { name: 'GitHub', url: 'https://github.com', handle: 'github.com/developer' },
      { name: 'LinkedIn', url: 'https://linkedin.com', handle: 'linkedin.com/in/developer' },
      { name: 'Email', url: 'mailto:contact@portfolio.dev', handle: 'contact@portfolio.dev' },
      { name: 'Resume', url: '#resume', handle: 'Download PDF' }
    ]
  }
};

export const usePortfolioStore = create((set) => ({
  activeZone: null,
  teleportTarget: null,
  clickTarget: null,
  isMoving: false,
  isJumping: false,
  flowerWord: 'WELCOME',
  resolutionMode: typeof window !== 'undefined' && window.localStorage?.getItem('komorebi_res_mode')
    ? window.localStorage.getItem('komorebi_res_mode')
    : 'high-res',

  setActiveZone: (zoneId) => set({ activeZone: zoneId }),
  setTeleportTarget: (target) => set({ teleportTarget: target, clickTarget: target }),
  clearTeleportTarget: () => set({ teleportTarget: null }),
  setClickTarget: (target) => set({ clickTarget: target }),
  clearClickTarget: () => set({ clickTarget: null }),
  setFlowerWord: (word) => set({ flowerWord: (word || 'WELCOME').toUpperCase() }),
  closeModal: () => set({ activeZone: null }),

  setResolutionMode: (mode) => {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('komorebi_res_mode', mode);
    }
    set({ resolutionMode: mode });
  },
  toggleResolutionMode: () => {
    set((state) => {
      const next = state.resolutionMode === 'high-res' ? 'slightly-increased' : 'high-res';
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('komorebi_res_mode', next);
      }
      return { resolutionMode: next };
    });
  }
}));
