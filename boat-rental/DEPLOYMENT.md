# Deployment Guide - Luxury Boat Rentals Website

## Prerequisites
- Node.js v18 or higher installed
- npm or yarn package manager
- Access to your hosting server (SSH access recommended)
- Git installed (for version control)

## Local Development Setup

```bash
# Navigate to project directory
cd boat-rental

# Install dependencies
npm install

# Start development server
npm run dev
```

The site will be available at `http://localhost:3000`

## Building for Production

```bash
# Build the project
npm run build

# Test the production build locally
npm start
```

This creates an optimized production build in the `.next` folder.

## Self-Hosting on Your Own Server

### Option 1: Direct Deployment (Simple)

1. **Upload files to server**
   ```bash
   scp -r boat-rental/ user@your-server.com:/var/www/
   ```

2. **Install dependencies on server**
   ```bash
   cd /var/www/boat-rental
   npm install --production
   ```

3. **Build on server**
   ```bash
   npm run build
   ```

4. **Start the application**
   ```bash
   npm start
   # Or use PM2 for auto-restart
   pm2 start "npm start" --name boat-rental
   ```

5. **Setup reverse proxy** (nginx example)
   ```nginx
   server {
       listen 80;
       server_name your-domain.com;

       location / {
           proxy_pass http://localhost:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
       }
   }
   ```

6. **Enable HTTPS** (Let's Encrypt)
   ```bash
   sudo apt-get install certbot python3-certbot-nginx
   sudo certbot certbot --nginx -d your-domain.com
   ```

### HTTPS Setup for Dynu Dynamic DNS (percent.mywire.org)

For testing with Dynu-hosted domains:

```bash
# 1. Install Certbot with Dynu plugin
sudo apt-get install certbot python3-certbot-nginx

# 2. Get SSL certificate for your Dynu domain
sudo certbot certonly --nginx -d percent.mywire.org

# 3. Configure nginx with SSL
sudo nano /etc/nginx/sites-available/boat-rental
```

Add this nginx config:
```nginx
server {
    listen 80;
    server_name percent.mywire.org;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name percent.mywire.org;

    ssl_certificate /etc/letsencrypt/live/percent.mywire.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/percent.mywire.org/privkey.pem;
    
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Then:
```bash
# 4. Enable the site
sudo ln -s /etc/nginx/sites-available/boat-rental /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx

# 5. Auto-renew certificates
sudo certbot renew --dry-run
```

**Result**: https://percent.mywire.org will be live with SSL ✅

### Option 2: Using PM2 Process Manager (Recommended)

1. **Install PM2**
   ```bash
   npm install -g pm2
   ```

2. **Create ecosystem.config.js**
   ```javascript
   module.exports = {
     apps: [{
       name: 'boat-rental',
       script: 'npm',
       args: 'start',
       env: {
         NODE_ENV: 'production',
         PORT: 3000
       },
       instances: 'max',
       exec_mode: 'cluster',
       error_file: './logs/error.log',
       out_file: './logs/out.log',
     }]
   };
   ```

3. **Start with PM2**
   ```bash
   pm2 start ecosystem.config.js
   pm2 save
   pm2 startup
   ```

4. **Monitor logs**
   ```bash
   pm2 logs boat-rental
   ```

### Option 3: Docker Deployment

1. **Create Dockerfile**
   ```dockerfile
   FROM node:18-alpine
   WORKDIR /app
   COPY . .
   RUN npm install
   RUN npm run build
   EXPOSE 3000
   CMD ["npm", "start"]
   ```

2. **Build and run**
   ```bash
   docker build -t boat-rental .
   docker run -p 3000:80 boat-rental
   ```

## Content Updates Without Downtime

### Updating Boat Information
1. Navigate to `/admin` on your live site
2. Log in with password (default: `admin123` - CHANGE THIS!)
3. Edit yacht details
4. Changes are saved immediately

### For Permanent Changes
1. Edit `public/boats.json` directly
2. Restart the application:
   ```bash
   pm2 restart boat-rental
   # or
   npm start (if running directly)
   ```

## Important Security Steps

1. **Change Admin Password** IMMEDIATELY
   - Edit `/app/admin/page.tsx`
   - Change: `const ADMIN_PASSWORD = 'admin123'`
   - Rebuild and deploy

2. **Environment Variables**
   - Create `.env.local` file
   - Never commit secrets to git
   - Add `.env.local` to `.gitignore`

3. **Enable HTTPS**
   - Use Let's Encrypt (free SSL)
   - Redirect HTTP to HTTPS

4. **Keep Dependencies Updated**
   ```bash
   npm audit
   npm update
   ```

## Production Checklist

- [ ] Change admin password
- [ ] Enable HTTPS/SSL
- [ ] Update site title/description in `app/layout.tsx`
- [ ] Add real boat images (replace Unsplash URLs in `public/boats.json`)
- [ ] Add actual 3D tour URLs for boats
- [ ] Setup email notifications for contact forms
- [ ] Test all forms and functionality
- [ ] Enable monitoring/logging
- [ ] Setup automated backups
- [ ] Configure proper error pages
- [ ] Test on mobile devices

## Database Integration (Optional)

Currently, boat data is stored in `public/boats.json`. For better management:

### PostgreSQL Setup
1. Install PostgreSQL
2. Create database and tables
3. Update admin page to use database queries
4. Update API route to save contact forms to database

### MongoDB Setup
1. Create MongoDB Atlas account
2. Install MongoDB driver: `npm install mongodb`
3. Connect and implement CRUD operations
4. Update admin and API routes

## Troubleshooting

### Port Already in Use
```bash
# Kill process on port 3000
lsof -ti:3000 | xargs kill -9
```

### Build Fails
```bash
# Clear cache and reinstall
rm -rf .next node_modules package-lock.json
npm install
npm run build
```

### Admin Login Not Working
- Verify password in `/app/admin/page.tsx`
- Clear browser cache/cookies
- Try incognito/private window

### 3D Tours Not Showing
- Verify iframe embed URL is correct
- Check browser console for errors
- Ensure URL works in standalone iframe

## Monitoring & Maintenance

```bash
# Check server status
pm2 status

# View real-time logs
pm2 logs boat-rental

# Monitor CPU/memory
pm2 monit

# Update logs rotation
pm2 install pm2-logrotate
```

## Support & Resources

- Next.js Docs: https://nextjs.org/docs
- Node.js Best Practices: https://nodejs.org/en/docs/
- nginx Documentation: https://nginx.org/en/docs/
- PM2 Documentation: https://pm2.keymetrics.io/docs/usage/pm2-doc-single-page/
