# Luxury Boat Rentals Website

Premium yacht rental website built with Next.js, TypeScript, Tailwind CSS, and React Hook Form.

## Features

- **Beautiful Luxury Design** - Dark theme with gold accents optimized for high-end presentation
- **Responsive Layout** - Mobile-first design that looks perfect on all devices
- **Boat Catalog** - Display multiple yachts with detailed information and galleries
- **3D Tour Support** - Ready for Matterport, YouTube, or custom 3D tour embeds
- **Contact Form** - Full validation with real-time error messages
- **Admin Dashboard** - Easy content management for boat listings (password-protected)
- **Self-Hostable** - Deploy on your own server or any Node.js hosting

## Quick Start

### Development
```bash
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000)

### Build & Production
```bash
npm run build
npm start
```

## Admin Access

Navigate to `/admin` and log in with password: `admin123` (change this in production)

### Managing Boats
1. Edit existing yachts: Click "Edit" on any yacht
2. Add new yachts: Click "+ Add New Yacht"
3. Add 3D tours: Paste Matterport URL or any iframe-compatible 3D tour link
4. Changes are saved to localStorage (replace with database for persistence)

## Content Management

### Boat Data Structure
Boats are stored in `public/boats.json`:

```json
{
  "id": 1,
  "name": "Azzura Pearl",
  "category": "Luxury Yacht",
  "price": "$2,500/day",
  "capacity": "12 guests",
  "length": "45m",
  "year": 2022,
  "description": "...",
  "image": "https://...",
  "features": ["Master Suite", "Spa", ...],
  "tour3d": "https://matterport.com/..."
}
```

### Adding 3D Tours
In the admin panel, paste any URL that works in an `<iframe>`:
- Matterport virtual tours
- YouTube 360 videos
- Custom Three.js or Babylon.js experiences
- Other 3D tour platforms

## Production Deployment

### On Your Own Server

1. **Install Node.js** (v18+)
2. **Clone/upload the project**
3. **Install dependencies**: `npm install`
4. **Build**: `npm run build`
5. **Run**: `npm start` (or use PM2 for auto-restart)
6. **Setup reverse proxy** (nginx/Apache) pointing to localhost:3000
7. **Change admin password** in `/app/admin/page.tsx`

### Environment Variables (Production)
Create `.env.local`:
```
NEXT_PUBLIC_SITE_URL=your-domain.com
```

### Database Integration (Optional)
Currently uses localStorage for admin edits. For production:
1. Connect to PostgreSQL, MongoDB, or Firebase
2. Update `/api/contact` route to save to database
3. Update admin page to fetch/save from database instead of localStorage

## Form Submissions

Contact form submissions are logged to console. In production, replace with:
- Email notifications (Nodemailer, SendGrid)
- Database storage
- CRM integration

## Customization

### Colors
- Edit gold color in `tailwind.config.ts`
- Update CSS gradients in `app/globals.css`

### Fonts
- Currently uses Playfair Display (serif) and Montserrat
- Change in `app/globals.css` @import

### Content
- Edit site title/description in `app/layout.tsx`
- Update boat details in `/admin` dashboard

## Support for Owner's 3D Content

The site supports any 3D tour format that can be embedded:
1. Record/capture your boats
2. Upload to Matterport, Kuula, or similar platform
3. Get the embed URL
4. Add via admin dashboard

## Security Notes

- Change default admin password immediately
- Use HTTPS in production
- Validate all form submissions server-side
- Keep dependencies updated: `npm audit`
