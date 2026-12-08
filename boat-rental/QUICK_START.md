# Quick Start Guide - Luxury Boat Rentals Website

## 🚀 Get Started in 2 Minutes

### 1. Install & Run
```bash
cd boat-rental
npm install
npm run dev
```
Then open: **http://localhost:3000**

### 2. Access Admin Dashboard
- Go to: **http://localhost:3000/admin**
- Password: `admin123` (change this in production!)
- Edit boats, add 3D tours, manage content

### 3. View Your Yachts
- Homepage with hero section: **http://localhost:3000**
- Yacht catalog: **http://localhost:3000/yachts**
- Contact form: **http://localhost:3000/contact**

## 📝 Key Features at a Glance

| Feature | Location | Description |
|---------|----------|-------------|
| Home Page | `/` | Hero section, luxury messaging |
| Yacht Catalog | `/yachts` | Grid view, modal details, 3D tours |
| Contact Form | `/contact` | Full validation, real-time errors |
| Admin Panel | `/admin` | Manage all boat information |

## 🎨 Customization (5 Minutes)

### Change Colors
Edit `tailwind.config.ts`:
```js
colors: {
  gold: "#your-gold-color",
}
```

### Update Boat Images
Edit `public/boats.json` - replace image URLs:
```json
"image": "https://your-image-url.com/boat.jpg"
```

### Add 3D Tours
In admin panel (/admin):
1. Click "Edit" on a yacht
2. Paste Matterport, YouTube, or custom 3D tour URL
3. Click "Save Changes"
4. Done! Tour appears on yacht details page

### Change Admin Password (IMPORTANT!)
Edit `app/admin/page.tsx`:
```js
const ADMIN_PASSWORD = 'your-new-secure-password';
```

## 🌐 Deploy to Your Server

**Simple Self-Hosting:**
```bash
# On your server
npm install --production
npm run build
npm start
```

Then use nginx/Apache to reverse proxy to localhost:3000

See **DEPLOYMENT.md** for detailed instructions.

## 📧 Contact Form Submissions

Currently logs to console. To use in production:

1. **Email Notifications** - Add nodemailer integration
2. **Database Storage** - Connect PostgreSQL/MongoDB
3. **CRM Integration** - Connect to your CRM

See API route at: `app/api/contact/route.ts`

## 🔒 Security Reminders

- [ ] Change admin password immediately
- [ ] Enable HTTPS before launch
- [ ] Update all dependencies: `npm update`
- [ ] Keep Node.js updated

## 📂 File Structure

```
boat-rental/
├── app/
│   ├── page.tsx           # Homepage
│   ├── yachts/page.tsx    # Yacht catalog
│   ├── contact/page.tsx   # Contact form
│   ├── admin/page.tsx     # Admin dashboard
│   ├── api/contact/       # Form submission API
│   ├── layout.tsx         # Main layout & navigation
│   └── globals.css        # Global styling
├── public/
│   └── boats.json         # Yacht data
└── tailwind.config.ts     # Tailwind configuration
```

## 🎥 Adding Your Own 3D Tours

1. **Record** your boats (phone video, drone, etc.)
2. **Upload** to Matterport or similar platform
3. **Get embed URL**
4. **Add in admin** panel under "3D Tour URL"

Supported platforms:
- Matterport (best for 360 tours)
- Kuula (YouTube 360 videos)
- Custom Three.js/Babylon.js experiences
- YouTube 360 videos
- Any iframe-embeddable content

## 📱 Mobile Ready

The site is fully responsive and looks great on:
- Desktop browsers
- Tablets
- Mobile phones
- All modern browsers

## 🆘 Troubleshooting

**Port 3000 in use?**
```bash
npx kill-port 3000
```

**Build error?**
```bash
rm -rf .next node_modules
npm install
npm run build
```

**Admin login fails?**
- Clear browser cache
- Try incognito window
- Check password in code

## 📞 Next Steps

1. ✅ Customize colors and content
2. ✅ Add your boat photos
3. ✅ Add 3D tour URLs
4. ✅ Change admin password
5. ✅ Deploy to your server
6. ✅ Enable HTTPS
7. ✅ Test everything
8. ✅ Go live!

## 📚 More Help

- **README.md** - Full documentation
- **DEPLOYMENT.md** - Production deployment guide
- **Next.js Docs** - https://nextjs.org/docs

---

Enjoy building your luxury boat rental website! 🛥️
