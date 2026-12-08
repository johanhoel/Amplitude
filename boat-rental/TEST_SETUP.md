# Test Setup - percent.mywire.org

Quick reference for deploying to your Dynu test domain.

## 🚀 Quick Deploy

```bash
# 1. On your server
cd /var/www/boat-rental
npm install --production
npm run build
npm start &

# 2. Check it's running
curl http://localhost:3000

# 3. Setup nginx reverse proxy
sudo nano /etc/nginx/sites-available/boat-rental
```

Paste this config:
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
# 4. Enable & test
sudo ln -s /etc/nginx/sites-available/boat-rental /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx

# 5. Get SSL certificate
sudo certbot certonly --nginx -d percent.mywire.org

# 6. Use PM2 for auto-restart (optional but recommended)
pm2 start "npm start" --name boat-rental
pm2 save
pm2 startup
```

## ✅ Test Checklist

- [ ] `https://percent.mywire.org` loads homepage
- [ ] `https://percent.mywire.org/yachts` shows yacht catalog
- [ ] `https://percent.mywire.org/contact` has working form
- [ ] `https://percent.mywire.org/admin` login with password `admin123`
- [ ] Admin panel can edit boats
- [ ] SSL certificate is valid (green lock in browser)

## 🔧 Troubleshooting

**Port 3000 in use:**
```bash
lsof -ti:3000 | xargs kill -9
```

**nginx won't start:**
```bash
sudo nginx -t  # Check for errors
sudo journalctl -u nginx -n 20  # View logs
```

**SSL certificate fails:**
```bash
sudo certbot renew --force-renewal
```

**Need to restart app:**
```bash
pm2 restart boat-rental
# or
pkill -f "npm start"
npm start &
```

## 📱 Test URLs

- **Homepage**: https://percent.mywire.org
- **Yachts**: https://percent.mywire.org/yachts
- **Contact**: https://percent.mywire.org/contact
- **Admin**: https://percent.mywire.org/admin (password: `admin123`)

---

**Ready for handover** once all tests pass! 🎯
