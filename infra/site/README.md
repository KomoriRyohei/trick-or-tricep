# curse-baton static site (S3 + CloudFront)

Serves `dist/site/` over HTTPS (needed for `getUserMedia` on mobile Safari).

## What gets created (ap-northeast-1)
- Private S3 bucket `curse-baton-site-<account-id>` (all public access blocked)
- CloudFront distribution (default `*.cloudfront.net` certificate, PriceClass_200, HTTP/2+3, redirect to HTTPS, `CachingOptimized`)
- Origin Access Control (sigv4) and a bucket policy allowing only that distribution to `s3:GetObject`

## Steps
```sh
cd infra/site
terraform init
terraform apply -var aws_profile=<profile>   # review the plan first
cd ../..
AWS_PROFILE=<profile> scripts/deploy-site.sh # build, upload, invalidate /index.html, print status lines
```
`terraform output site_url` prints the URL. Terraform state is local (git-ignored).

## Cost estimate
Roughly a few cents to under 1 USD per month for demo traffic: S3 storage of ~25 MB is negligible, and CloudFront's
free tier (1 TB transfer and 10M requests per month) should cover a hackathon demo. Without the free tier,
data transfer is about 0.1 USD per GB.

## Clean up
```sh
aws s3 rm s3://curse-baton-site-<account-id> --recursive --profile <profile>
cd infra/site && terraform destroy -var aws_profile=<profile>
```
(The bucket must be emptied first; it is not created with `force_destroy`.)
