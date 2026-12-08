# Scan2Save Functions Guide

A comprehensive guide explaining the core functions, design decisions, and best practices used in the Scan2Save mango disease detection application.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Context Providers](#context-providers)
3. [Authentication Functions](#authentication-functions)
4. [Scan & Analysis Functions](#scan--analysis-functions)
5. [Database Operations (Supabase)](#database-operations-supabase)
6. [Utility Functions](#utility-functions)
7. [Custom Hooks](#custom-hooks)
8. [Model Integration (YOLO)](#model-integration-yolo)
9. [State Management Decisions](#state-management-decisions)

---

## Architecture Overview

### Why React Context API?

The application uses **React Context API** instead of Redux or MobX for state management. Here's why:

```
┌─────────────────────────────────────────────────────┐
│                    App.jsx                          │
│  ┌─────────────────────────────────────────────┐   │
│  │           ThemeProvider                      │   │
│  │  ┌───────────────────────────────────────┐  │   │
│  │  │         AuthProvider                   │  │   │
│  │  │  ┌─────────────────────────────────┐  │  │   │
│  │  │  │        ScanProvider             │  │  │   │
│  │  │  │     (App Components)            │  │  │   │
│  │  │  └─────────────────────────────────┘  │  │   │
│  │  └───────────────────────────────────────┘  │   │
│  └─────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────┘
```

**Benefits:**
- **Simplicity**: No additional libraries needed
- **Performance**: Context is sufficient for this app's scale
- **Maintainability**: Easier to understand for team members
- **Tree-shaking**: Smaller bundle size

---

## Context Providers

### 1. AuthContext (`src/context/AuthContext.jsx`)

**Purpose**: Manages all authentication state and user session handling.

#### Key Functions Explained

```javascript
// Why useAuth hook throws error when used outside provider?
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};
```

**Why this pattern?**
- Ensures components using authentication are properly wrapped
- Provides clear error messages during development
- Prevents undefined context bugs in production

#### Session Initialization

```javascript
const initializeAuth = async () => {
  // Minimum 3 second initialization display
  const startTime = Date.now();
  
  // Check for demo user in sessionStorage first
  const demoUserStr = sessionStorage.getItem('demoUser');
```

**Why 3-second minimum display?**
- Provides consistent user experience
- Prevents "flash" of loading screen
- Gives time for smooth fade transitions
- Ensures all background operations complete

**Why check sessionStorage for demo user?**
- Supports testing without real authentication
- Enables offline development scenarios
- Demo accounts persist only during browser session (more secure)

#### Auth State Change Listener

```javascript
const { data: { subscription } } = supabase.auth.onAuthStateChange(...)
```

**Why subscribe to auth changes?**
- Detects session expiration automatically
- Handles token refresh seamlessly
- Responds to sign-out from other tabs
- Keeps UI synchronized with authentication state

---

### 2. ScanContext (`src/context/ScanContext.jsx`)

**Purpose**: Manages scan operations, history, and YOLO model state.

#### Scan History Grouping Logic

```javascript
const loadHistory = async (userId) => {
  // Group scans by image_url and analyzed_at
  const groupedScans = {};
  
  result.data.forEach(scan => {
    const timestamp = new Date(scan.analyzed_at).getTime();
    const groupKey = `${scan.image_url}_${Math.floor(timestamp / 1000)}`;
```

**Why group scans?**
- One image can have multiple disease detections
- Prevents duplicate entries in history list
- Maintains relationship between detections from same analysis
- Uses 1-second timestamp window to account for database insertion delays

#### Real-time Subscriptions

```javascript
const subscription = subscribeToScans(user.id, (payload) => {
  console.log('🔔 Scan update:', payload);
  loadHistory(user.id);
});
```

**Why real-time subscriptions?**
- Syncs data across multiple devices
- Shows updates without manual refresh
- Enables collaborative features in future
- Provides instant feedback on scan completion

---

### 3. ThemeContext (`src/context/ThemeContext.jsx`)

**Purpose**: Manages dark/light theme with system preference support.

```javascript
const [isDark, setIsDark] = useState(() => {
  // Check localStorage for saved preference
  const saved = localStorage.getItem('scan2save_theme');
  if (saved) {
    return saved === 'dark';
  }
  // Check system preference
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
});
```

**Why this initialization order?**
1. **User preference first**: Respects explicit user choice
2. **System preference fallback**: Matches OS settings if no choice made
3. **Lazy initialization**: Uses function form of `useState` for performance

**Why `document.documentElement.classList`?**
- Tailwind CSS uses `.dark` class on root element
- Enables CSS-based theme switching
- No JavaScript re-renders needed for style changes
- Works with any CSS framework

---

## Authentication Functions

### Sign Up Function (`src/utils/supabase.js`)

```javascript
export const signUp = async (email, password, name = '') => {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        name: name || email.split('@')[0]
      }
    }
  })
```

**Why store name in `options.data`?**
- Stores user metadata in Supabase Auth
- Available immediately after signup (no separate profile creation needed)
- Survives even if profile table insert fails
- Provides fallback for display name

**Why `email.split('@')[0]` as default name?**
- Users often skip optional fields
- Creates meaningful default from email
- Better UX than showing "undefined" or empty

### Session Management

```javascript
export const getSession = async () => {
  const { data: { session }, error } = await supabase.auth.getSession()
```

**Why separate `getCurrentUser()` and `getSession()`?**
- `getSession()`: Returns full session with tokens (for API calls)
- `getCurrentUser()`: Returns just user data (for display)
- Different use cases require different data
- Reduces unnecessary data transfer

---

## Scan & Analysis Functions

### Image Analysis Flow

```javascript
// src/pages/ScanPage.jsx
const handleAnalyze = async () => {
  // 1. Validate prerequisites
  if (!selectedImage) {
    showToast(tx.selectImageFirst, 'warning');
    return;
  }

  // 2. Show progress indicator
  setAnalyzing(true);
  setProgress(0);

  // 3. Simulate progress for UX
  const progressInterval = setInterval(() => {
    setProgress(prev => prev >= 90 ? 90 : prev + 10);
  }, 250);

  // 4. Analyze image
  const result = await analyzeImage(selectedImage);
```

**Why progress simulation?**
- Real ML inference time is unpredictable
- Visual progress improves perceived performance
- Stops at 90% to wait for actual completion
- Jumps to 100% when analysis truly finishes

### Multiple Detection Handling

```javascript
// src/utils/mockAPI.js
const numDetections = Math.floor(Math.random() * 3) + 1;
const detections = [];
const usedDiseases = new Set();

for (let i = 0; i < numDetections; i++) {
  // Ensure we don't duplicate classes
  let randomDisease;
  do {
    randomDisease = diseases[Math.floor(Math.random() * diseases.length)];
  } while (usedDiseases.has(randomDisease) && attempts < 10);
```

**Why prevent duplicate classes?**
- One image can have multiple diseases, but not same disease twice
- More realistic simulation
- Better UX with varied results
- Matches real YOLO behavior

---

## Database Operations (Supabase)

### Scan Saving Strategy

```javascript
export const saveScan = async (userId, scanData) => {
  // If allDetections exists, save each detection as a separate record
  const detectionsToSave = scanData.allDetections || [scanData];
  
  const scanRecords = detectionsToSave.map(detection => ({
    user_id: userId,
    disease_id: detection.id || detection.diseaseId,
    disease_name: detection.disease,
    // ... more fields
  }));
```

**Why save multiple records per scan?**
- Each detection is independent data point
- Enables filtering by specific diseases
- Better analytics (count by disease type)
- Supports multiple disease detection in one image

### Real-time Subscriptions Pattern

```javascript
export const subscribeToScans = (userId, callback) => {
  return supabase
    .channel(`scans:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'scans',
        filter: `user_id=eq.${userId}`
      },
      callback
    )
    .subscribe()
}
```

**Why filter by user_id?**
- Reduces unnecessary notifications
- Better performance (less data transferred)
- Security (users only see their data)
- Prevents cross-user data leaks

**Why `event: '*'`?**
- Catches INSERT, UPDATE, and DELETE
- Single subscription handles all operations
- Simplifies client-side code

---

## Utility Functions

### Date Formatting (`src/utils/helpers.js`)

```javascript
export const formatDate = (date) => {
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) {
    // Show minutes/hours for today
  } else if (diffDays === 1) {
    return 'Yesterday';
  } else if (diffDays < 7) {
    return `${diffDays} days ago`;
  } else {
    // Full date for older
  }
};
```

**Why relative times?**
- More intuitive than absolute dates
- "5 minutes ago" is clearer than "2/12/2026 10:45 AM"
- Provides context at a glance
- Common UX pattern users expect

### Severity Color Mapping

```javascript
export const getSeverityColor = (severity) => {
  switch (severity?.toLowerCase()) {
    case 'high': return 'text-red-600 bg-red-100';
    case 'medium': return 'text-orange-600 bg-orange-100';
    case 'low': return 'text-yellow-600 bg-yellow-100';
    case 'none': return 'text-green-600 bg-green-100';
    default: return 'text-gray-600 bg-gray-100';
  }
};
```

**Why return Tailwind classes?**
- Consistent styling throughout app
- No manual color management
- Easy to change colors in one place
- Works with dark mode (via Tailwind)

### File to Base64 Conversion

```javascript
export const fileToBase64 = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result);
    reader.onerror = (error) => reject(error);
  });
};
```

**Why base64 for images?**
- Easy to store/transmit as string
- Works directly with `<img src="">`
- No separate file upload needed
- Simplifies offline capabilities

**Trade-offs:**
- ~33% larger than binary
- Slower for very large files
- For production: Consider cloud storage for images >1MB

---

## Custom Hooks

### useCamera Hook (`src/hooks/useCamera.js`)

```javascript
export const useCamera = () => {
  const [hasPermission, setHasPermission] = useState(null);
  const [stream, setStream] = useState(null);

  const requestPermission = async () => {
    const mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' }
    });
```

**Why `facingMode: 'environment'`?**
- Uses rear camera on mobile devices
- Better for photographing plants
- Front camera would be awkward for this use case
- Fallback to any camera if rear unavailable

**Why separate state for `hasPermission` and `stream`?**
- `hasPermission`: For UI feedback (show different messages)
- `stream`: Actual video stream for preview
- Separation allows "permission denied" UI without errors

### useTranslation Hook (`src/hooks/useTranslation.js`)

```javascript
export const useTranslation = () => {
  const { user } = useAuth();
  const language = user?.language || 'en';

  const translate = (section, key) => {
    return t(language, section, key);
  };
```

**Why hook-based translations?**
- Automatic re-render when language changes
- Access to user's language preference
- Clean API: `tx.buttonText` instead of `t('scan', 'buttonText')`
- Enables section-based loading (performance)

---

## Model Integration (YOLO)

### Model Configuration (`src/utils/yoloModel.js`)

```javascript
const MODEL_CONFIG = {
  path: '/yolov8m.pt',
  modelName: 'YOLOv8m',
  dataset: 'Mango-Leaf-Diseases-v2',
  classes: ['Die Back', 'Healthy', 'Powder Mildew'],
  inputSize: 640,
  confThreshold: 0.5,
  iouThreshold: 0.45
};
```

**Why YOLOv8m (Medium)?**
- Balance between speed and accuracy
- Small (n) version: faster but less accurate
- Large (l) version: more accurate but slower
- Medium works well on web/mobile

**Why 640 input size?**
- Standard YOLO training resolution
- Good balance of detail and performance
- Larger images don't improve accuracy significantly
- Smaller images lose important details

**Why 0.5 confidence threshold?**
- Below 50% = too uncertain to display
- Reduces false positives
- User can still see lower confidence detections if needed
- Industry standard for object detection

### Class Mapping Strategy

```javascript
const CLASS_MAPPING = {
  0: {
    id: 'die-back',
    disease: 'Die Back',
    description: 'Fungal disease causing branch dieback',
    severity: 'High'
  },
  // ...
};
```

**Why map indices to objects?**
- YOLO outputs numeric class indices
- Users need human-readable names
- Centralizes disease information
- Easy to add new classes later

---

## State Management Decisions

### Why Context Over Redux?

| Factor | Context API | Redux |
|--------|-------------|-------|
| Bundle Size | None (built-in) | +7kb min |
| Complexity | Low | Medium-High |
| Boilerplate | Minimal | Significant |
| Learning Curve | Gentle | Steeper |
| Dev Tools | React DevTools | Redux DevTools |
| Our App Size | ✅ Sufficient | Overkill |

### Why Separate Contexts?

```jsx
<ThemeProvider>      {/* Rarely changes */}
  <AuthProvider>     {/* Changes on login/logout */}
    <ScanProvider>   {/* Changes frequently */}
      <App />
    </ScanProvider>
  </AuthProvider>
</ThemeProvider>
```

**Benefits:**
- Theme changes don't re-render auth components
- Auth changes don't re-render scan components
- Better performance through isolation
- Cleaner separation of concerns

### Loading State Pattern

```javascript
const [loading, setLoading] = useState(true);
const [fadeOut, setFadeOut] = useState(false);

// Trigger fade out before hiding
setFadeOut(true);
await new Promise(resolve => setTimeout(resolve, 500));
setLoading(false);
```

**Why fadeOut state?**
- Smooth transitions between states
- Prevents jarring UI changes
- CSS animations need time to complete
- Two states allow CSS-only animations

---

## Disease Data Management

### Caching Strategy (`src/utils/diseaseHelpers.js`)

```javascript
let diseasesCache = null;
let diseasesCacheTime = null;
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

export const fetchDiseases = async () => {
  const now = Date.now();
  if (diseasesCache && (now - diseasesCacheTime) < CACHE_DURATION) {
    return diseasesCache;
  }
```

**Why cache disease data?**
- Disease info rarely changes
- Reduces database calls
- Faster subsequent loads
- 5-minute TTL balances freshness with performance

**Why module-level cache instead of state?**
- Survives component unmounts
- Shared across all components
- No unnecessary re-renders
- Simpler than context for static data

---

## Error Handling Patterns

### Consistent Return Format

```javascript
// All Supabase functions follow this pattern:
return { success: true, data }
// or
return { success: false, error: error.message }
```

**Why this format?**
- Predictable response structure
- Easy error checking: `if (!result.success)`
- Error messages always available
- No try/catch needed in calling code

### Console Logging Pattern

```javascript
console.log('📝 Signing up user:', email)
// ...
console.log('✅ Signup successful')
// or
console.error('❌ Signup failed:', error.message)
```

**Why emoji prefixes?**
- Visual scanning in console logs
- Quick identification of log type
- Distinguishes app logs from library logs
- Makes debugging faster and easier

---

## Security Considerations

### Why Session Storage for Demo User?

```javascript
sessionStorage.setItem('demoUser', JSON.stringify(demoUser));
```

**Session Storage vs Local Storage:**
- `sessionStorage`: Clears when browser closes
- `localStorage`: Persists indefinitely
- Demo accounts should be temporary
- Prevents demo data accumulation

### Row-Level Security (RLS)

```javascript
filter: `user_id=eq.${userId}`
```

**Why filter on client AND server?**
- Client filter: Performance (less data transferred)
- Server RLS: Security (can't be bypassed)
- Defense in depth approach
- Never trust client-side filtering alone

---

## Performance Optimizations

### Lazy State Initialization

```javascript
const [isDark, setIsDark] = useState(() => {
  // This function runs once on mount
  return localStorage.getItem('theme') === 'dark';
});
```

**Why function instead of direct value?**
- `localStorage.getItem()` is synchronous I/O
- Function form only runs once
- Direct value would run on every render
- Critical for expensive initial computations

### Parallel Data Loading

```javascript
// Multiple independent operations can run together
Promise.all([
  loadHistory(user.id),
  initializeModel(),
  fetchDiseases()
]);
```

**When to parallelize:**
- Independent operations
- No shared dependencies
- Reduces total load time
- Don't parallelize dependent calls

---

## Summary

This application uses carefully chosen patterns and technologies:

1. **React Context** for manageable state complexity
2. **Supabase** for backend simplicity
3. **Tailwind CSS** for rapid styling
4. **YOLOv8** for accurate detection
5. **Progressive enhancement** for better UX

Each function is designed with:
- Clear single responsibility
- Predictable return values
- Comprehensive error handling
- Performance considerations
- Security best practices

---

## Further Reading

- [USER_GUIDE.md](USER_GUIDE.md) - End-user documentation
- [ARCHITECTURE.md](ARCHITECTURE.md) - System architecture details
- [YOLO_INTEGRATION.md](YOLO_INTEGRATION.md) - Model integration guide
- [SUPABASE_SETUP.md](SUPABASE_SETUP.md) - Database setup instructions
